import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese cheese lists animal rennet as `coalho`. Spanish cheese lists it
 * as `cuajo`. The safety haystack is not translated, and English `rennet`
 * does not match. Microbial coalho, cheese names, and generic coagulants stay
 * SAFE for vegetarian. Halal and kosher do not use these tokens.
 */
const OFF_IBERIAN_RENNET = {
  // 7798432770099 — cottage cheese. English field is still Spanish. Sole rennet word for vegetarian.
  cottage: {
    en: 'leche descremada, crema de leche, fermento lactico, cuajo, est: cloruro de calcio, contiene leche.',
    text: 'leche descremada, crema de leche, fermento lactico, cuajo, est: cloruro de calcio, contiene leche.',
  },
  // 2350965003881 — mixed cured cheese. English field empty.
  mezcla: {
    en: '',
    text: 'Leche de vaca (50 %), leche de oveja (25%), leche de cabra (15%), sal, cuajo, fermentos lácticos. \nConservadores ( E-202, E-235), colorante (E-172)',
  },
  // 7898695690025 — queijo coalho light. Vegetarian has no English meat/rennet word besides COALHO.
  coalhoLight: {
    en: '',
    text: 'LEITE PASTEURIZADO PARCIALMENTE DESNATADO, CLORETO DE SÓDIO (SAL) ESTABILIZANTE CLORETO DE CÁLCIO - (INS 509) E COALHO. ALÉRGICOS: CONTÉM LEITE. CONTEM LACTOSE. NÃO CONTÉM GLÚTEN.',
  },
} as const

const RENNET_DIETS = ['vegan', 'vegetarian', 'plant_based'] as const
const RENNET_OK_DIETS = ['halal', 'kosher'] as const
const ENGLISH_RENNET_OR_MEAT =
  /milk|eggs?\b|meat|chicken|beef|pork|lamb|fish|shellfish|honey|gelatin|gelatine|whey|casein|lactose|cream|butter|cheese|yogurt|yoghurt|lard|tallow|anchov|rennet|isinglass|carmine|e120|cochineal|shellac|e904|l.cysteine|e920|castoreum|\bturkey\b/i

function haystack(label: { en: string; text: string }): string {
  return extractEnglishIngredientHaystackForSafety({
    ingredients_text: label.text,
    ingredients_text_en: label.en,
  })
}

function scan(ingredientText: string): ScanResult {
  return {
    product: {
      id: 'p',
      barcode: '7798432770099',
      name: 'Test',
      brand: '',
      ingredientText,
      source: 'openfoodfacts',
      createdAt: '',
      updatedAt: '',
    },
    safetyStatus: 'SAFE',
    matchedAllergens: [],
    matchedSensitivities: [],
    smartSummary: '',
    ingredientBreakdown: [],
    insights: [],
  }
}

function statusFor(preferences: string[], ingredientText: string) {
  return personalizeScanResult(scan(ingredientText), {
    allergies: [],
    sensitivities: [],
    preferences,
    goal: '',
  }).safetyStatus
}

test('vegan, vegetarian, and plant-based flag Iberian coalho and cuajo when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_IBERIAN_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /coalho|cuajo/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    if (name !== 'coalhoLight') {
      assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    }
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'sal, cuajo, fermentos'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'E COALHO'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'CUAJO'), 'UNSAFE')
})

test('microbial coalho, cheese names, and generic coagulants stay safe for vegetarian', () => {
  const staySafe = [
    // 5603672001990 — microbial coalho
    '_LEITE_ de vaca pasteurizado, sal, conservante: E202, cloreto de cálcio,coalho microbiano e fermentos _LÁCTEOS_.',
    'coalho microbiano',
    'cuajo microbiano',
    'cuajo vegetal',
    'coalho vegetal',
    'hecho con cuajo vegetal',
    // 5604807300025 — thistle coagulant, not animal rennet
    'LEITE de Ovelha crú, sal e cardo.',
    // 7896030519468 / 0789821515046 — generic coagulante
    'Leite pasteurizado, cloreto de sódio (sal), cloreto de cálcio, coagulante, conservador natamicina',
    'Leite pasteurizado, cloreto de sódio, cloreto de cálcio, fermento lático, coagulante.',
    'queijo coalho',
    'queijo de coalho',
    'linguiça com queijo coalho',
    'sin cuajo',
    'sem coalho',
    'cuajada',
    'enzyme coagulante',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: '',
    text: '_LEITE_ de vaca pasteurizado, sal, conservante: E202, cloreto de cálcio,coalho microbiano e fermentos _LÁCTEOS_.',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, cuajo, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, coalho, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'queijo coalho, coalho microbiano'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'queijo coalho, coalho'), 'UNSAFE')
})

test('fit score flags coalho and cuajo for rennet-rejecting diets only', () => {
  const names = ['cuajo', 'fermentos lácticos', 'sal']
  for (const preference of RENNET_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of RENNET_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const microbial = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['coalho microbiano', 'sal']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)

  const cheeseName = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['queijo coalho', 'sal']
  )
  assert.deepEqual(cheeseName.goalConflicts, [])
  assert.equal(cheeseName.preferencePenalty, 0)
})
