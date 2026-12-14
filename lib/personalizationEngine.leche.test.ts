import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Spanish labels name milk `leche` and egg `huevo`. The safety haystack keeps
 * `ingredients_text_en` even when Open Food Facts stored that field in Spanish.
 * English `milk` and `egg` do not match. `crema` does not match `cream`.
 * Vegetarian, halal, and kosher allow milk and eggs, so they do not use these tokens.
 * Plant milks (`leche de coco` and the other plant bases) stay SAFE.
 */
const OFF_SPANISH_DAIRY_OR_EGG = {
  // 7804644450527 — skim milk; the list never says milk
  descremada: {
    en: 'Leche natural descremada. Contiene leche.',
    text: 'Leche natural descremada. Contiene leche.',
  },
  // 7798432770099 — cottage cheese; crema is not cream, cuajo is not this fix
  cottage: {
    en: 'leche descremada, crema de leche, fermento lactico, cuajo, est: cloruro de calcio, contiene leche.',
    text: 'leche descremada, crema de leche, fermento lactico, cuajo, est: cloruro de calcio, contiene leche.',
  },
  // 7501040095337 — drinkable yogurt. Unqualified Leche plus a later Leche de Coco.
  // The stored English field is this short list, not the longer Spanish one.
  cocoYogurt: {
    en: 'Leche,Proteina de Leche, Crema de Leche, Culivos Lácticos, Leche de Coco, Almidón modificado, Saborizante, Stevia, E-330, E-202, E471.',
    text: 'Leche,Proteina de Leche, Crema de Leche, Culivos Lácticos, Leche de Coco, Almidón modificado, Saborizante, Stevia, E-330, E-202, E471.',
  },
  // 7804100003823 — eggs, one word
  huevo: {
    en: 'Huevo.',
    text: 'Huevo.',
  },
  // 7807910048053 — plural eggs
  huevos: {
    en: 'Huevos. Contiene huevo.',
    text: 'Huevos. Contiene huevo.',
  },
  // 7804644451500 — liquid egg white
  clara: {
    en: 'Clara de huevo y vitamina C. Alérgena Huevo',
    text: 'Clara de huevo y vitamina C. Alérgena Huevo',
  },
} as const

const OFF_PLANT_MILK = {
  // 7804635391082 — coconut golden milk
  golden: {
    en: 'Leche de coco, cúrcuma, canela, jengibre, pimienta negra, cardamomo, clavo de olor, nuez moscada.',
    text: 'Leche de coco, cúrcuma, canela, jengibre, pimienta negra, cardamomo, clavo de olor, nuez moscada.',
  },
  // 8436042561674 — sweetened condensed coconut milk; "extrado" is the stored spelling
  condensed: {
    en: 'extrado de leche de coco, azucar',
    text: 'extrado de leche de coco, azucar',
  },
} as const

const DAIRY_DIETS = ['vegan', 'plant_based'] as const
const DAIRY_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
const ENGLISH_DAIRY_OR_MEAT =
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
      barcode: '7804644450527',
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

test('vegan and plant-based flag Spanish leche and huevo when the list never says milk or egg', () => {
  for (const [name, label] of Object.entries(OFF_SPANISH_DAIRY_OR_EGG)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /leches?|huevos?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of DAIRY_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'LECHE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'leches'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'tres leches'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'HUEVO'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'huevos'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'clara de huevo'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'arroz con leche'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'chocolate con leche'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'leche de vaca'), 'UNSAFE')
})

test('plant milks stay safe, including a list that also has unqualified leche', () => {
  for (const [name, label] of Object.entries(OFF_PLANT_MILK)) {
    const text = haystack(label)
    assert.match(text, /leche de coco/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const plantPhrases = [
    'leche de coco',
    'Leche de Coco',
    'leche de almendras',
    'leche de almendra',
    'leche de avena',
    'leche de soja',
    'leche de soya',
    'leche de arroz',
    'leche de coco en polvo',
    'arroz con leche de coco',
    'lechuga',
    'crema lechera',
    'ácido láctico',
    'acido lactico',
  ]
  for (const raw of plantPhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const mixed = haystack(OFF_SPANISH_DAIRY_OR_EGG.cocoYogurt)
  assert.match(mixed, /Leche de Coco/)
  assert.equal(statusFor(['vegan'], 'Leche de Coco'), 'SAFE')
  assert.equal(statusFor(['vegan'], mixed), 'UNSAFE')
})

test('English milk and egg still flag vegan and plant-based only', () => {
  for (const preference of DAIRY_DIETS) {
    assert.equal(statusFor([preference], 'salt, milk, cultures'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'salt, egg, water'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'salt, leche, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'Huevo.'), 'SAFE')
  assert.equal(statusFor(['halal'], 'leche descremada, crema de leche'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'Clara de huevo'), 'SAFE')
})

test('fit score flags leche and huevo for vegan and plant-based only', () => {
  const names = ['Leche natural descremada', 'cultivos']
  for (const preference of DAIRY_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of DAIRY_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const eggWhite = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Clara de huevo', 'vitamina C']
  )
  assert.equal(eggWhite.goalConflicts.length > 0, true)
  assert.ok(eggWhite.preferencePenalty >= 20)

  const coconut = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['Leche de coco', 'cúrcuma', 'canela']
  )
  assert.deepEqual(coconut.goalConflicts, [])
  assert.equal(coconut.preferencePenalty, 0)

  const coconutToken = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Leche de Coco']
  )
  assert.deepEqual(coconutToken.goalConflicts, [])

  const dairyOk = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['Huevos', 'agua']
  )
  assert.deepEqual(dairyOk.goalConflicts, [])
  assert.equal(dairyOk.preferencePenalty, 0)
})
