import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Italian cheese lists animal rennet as `caglio`. The safety haystack is not
 * translated, and English `rennet` does not match. Microbial caglio stays SAFE
 * for vegetarian. Halal and kosher do not use this token.
 */
const OFF_ITALIAN_RENNET = {
  // 8002330064600 — crescenza. English field is still Italian.
  crescenza: {
    en: 'Latte, crema di latte, fermenti lattici, sale, caglio',
    text: 'Latte, crema di latte, fermenti lattici, sale, caglio',
  },
  // 8002004437259 — Biraghini snack. English field empty.
  biraghini: {
    en: '',
    text: 'Latte, sale, caglio.',
  },
  // 8000430058420 — Gorgonzola DOP. English field empty.
  gorgonzola: {
    en: '',
    text: 'LATTE, sale, caglio.\r\nCrosta non commestibile.',
  },
  // 8000430240108 — Crema bel paese. Caglio is inside the cheese parenthetical.
  belPaese: {
    en: '',
    text: 'Formaggi (latte, sale, caglio), acqua, siero di latte in polvere e/o concentrato, burro (crema di latte e/o di siero di latte), proteine del latte, sali di fusione: polifosfati di sodio, citrati di sodio.',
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
      barcode: '8002330064600',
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

test('vegan, vegetarian, and plant-based flag Italian caglio when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_ITALIAN_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /caglio/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'sale, caglio, fermenti'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'CAGLIO'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'caglio animale'), 'UNSAFE')
})

test('microbial and vegetable caglio stay safe for vegetarian', () => {
  const staySafe = [
    // 8001120024930 — mozzarella with microbial rennet
    'Latte, sale, caglio microbico, fermenti lattici',
    // 4056489844327 — feta with microbial rennet
    '_Latte_ ovino pastorizzato, _latte_ caprino pastorizzato, sale, caglio microbico, fermenti lattici',
    // 20092665 — gouda with microbial rennet
    'Latte pastorizzato, sale, fermenti lattici, caglio microbico.',
    'caglio microbico',
    'caglio vegetale',
    'caglio di origine microbica',
    'senza caglio',
    'without caglio',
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
    text: 'Latte, sale, caglio microbico, fermenti lattici',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, caglio, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, caglio, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'caglio microbico'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'caglio microbico, caglio'), 'UNSAFE')
})

test('fit score flags caglio for rennet-rejecting diets only', () => {
  const names = ['caglio', 'fermenti lattici', 'sale']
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
    ['caglio microbico', 'sale']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
