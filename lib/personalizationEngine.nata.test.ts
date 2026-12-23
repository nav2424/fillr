import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese, Brazilian, and Spanish labels name cream `nata` / `natas`.
 * The safety haystack keeps `ingredients_text_en` even when Open Food Facts
 * stored that field in Portuguese, and falls back to `ingredients_text` when
 * the English field is empty. English `cream` does not match. Vegetarian,
 * halal, and kosher allow cream.
 */
const OFF_DAIRY_CREAM = {
  // 5601049614330 — Azorean butter. English field empty. Sole cream signal.
  acoriana: {
    en: '',
    text: '_Nata_ pasteurizada e sal: 1,5%.',
  },
  // 5601049612336 — traditional salted butter. English field empty.
  tradicional: {
    en: '',
    text: '_Nata_ pasteurizada, sal: 1,2%, _fermentos lácteos_.',
  },
  // 5603722493942 — salted butter. English field empty.
  comSal: {
    en: '',
    text: '_Nata_ pasteurizada, sal: 2% e _fermentos lácteos_',
  },
} as const

const OFF_NOT_DAIRY_CREAM = {
  // 8850389106280 — peach drink. Coconut gel, not dairy cream.
  mogu: {
    en: '',
    text: 'Water 63.67%, Nata de Coco 25%, Fructose 7%, 4% Sugar, Acidity Regulators (Citric acid, Calcium lactate), Natural Flavor (Peach), Preservative (Sodium Benzoate)',
  },
  // 8850389115367 — blackcurrant drink. English "coconut nata".
  coconutNata: {
    en: '',
    text: 'water, coconut nata (coconut cubes) 25%, fructose, sucrose, acidifiers (citric acid, calcium lactate), blackcurrant flavour, preservatives e211, gelling agent',
  },
} as const

const CREAM_DIETS = ['vegan', 'plant_based'] as const
const CREAM_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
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
      barcode: '5601049614330',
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

test('vegan and plant-based flag Portuguese nata when the list never says cream', () => {
  for (const [name, label] of Object.entries(OFF_DAIRY_CREAM)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /natas?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of CREAM_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of CREAM_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'NATA'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'natas'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_Nata_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_natas_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'nata pasteurizada'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'nata para montar'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'nata líquida'), 'UNSAFE')
})

test('cream flavor, plant cream, and coconut nata stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_NOT_DAIRY_CREAM)) {
    const text = haystack(label)
    assert.match(text, /natas?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...CREAM_DIETS, ...CREAM_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const safePhrases = [
    'sabor nata',
    'sabor a nata',
    'sabor de nata',
    'preparado sabor nata',
    'aroma de nata',
    'aromatizante idêntico ao natural de nata',
    'nata de coco',
    'nata de cocos',
    'coconut nata',
    'nata de soja',
    'nata de aveia',
    'nata vegetal',
    'nata vegana',
    'leite',
    'queijo',
    'manteiga',
    'iogurte',
  ]
  for (const raw of safePhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...CREAM_DIETS, ...CREAM_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English cream still flags vegan and plant-based only', () => {
  for (const preference of CREAM_DIETS) {
    assert.equal(statusFor([preference], 'cream, salt'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'nata, sal'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Nata, sal'), 'SAFE')
  assert.equal(statusFor(['halal'], 'nata pasteurizada'), 'SAFE')
  assert.equal(statusFor(['kosher'], '_Nata_'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'sabor a nata'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'nata de coco'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'Farinha, nata de coco, nata'), 'UNSAFE')
})

test('fit score flags nata for vegan and plant-based only', () => {
  const names = ['Nata pasteurizada', 'sal']
  for (const preference of CREAM_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.ok(hit.goalConflicts.length > 0, preference)
  }
  for (const preference of CREAM_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(miss.goalConflicts.length, 0, preference)
  }

  const coconut = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Nata de Coco', 'açúcar']
  )
  assert.equal(coconut.goalConflicts.length, 0)

  const flavor = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['aroma de nata', 'açúcar']
  )
  assert.equal(flavor.goalConflicts.length, 0)
})
