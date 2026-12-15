import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Italian labels name milk `latte` and egg `uova` / `uovo`. The safety haystack
 * keeps `ingredients_text_en` even when Open Food Facts stored that field in
 * Italian, and falls back to `ingredients_text` when the English field is empty.
 * English `milk` and `egg` do not match. `crema` does not match `cream`.
 * `caglio` is not rennet. Vegetarian, halal, and kosher allow milk and eggs.
 * Plant milks (`latte di soia` and the other plant bases) stay SAFE.
 */
const OFF_ITALIAN_DAIRY_OR_EGG = {
  // 8002330064600 — crescenza; crema is not cream, caglio is not this fix
  crescenza: {
    en: 'Latte, crema di latte, fermenti lattici, sale, caglio',
    text: 'Latte, crema di latte, fermenti lattici, sale, caglio',
  },
  // 8001120024930 — mozzarella; English field is empty
  mozzarella: {
    en: '',
    text: 'Latte, sale, caglio microbico, fermenti lattici',
  },
  // 8004263916599 — whole milk, one word in the stored English field
  pam: {
    en: 'Latte',
    text: 'Latte',
  },
  // 8056093140088 — whole milk, uppercase
  intero: {
    en: '',
    text: 'LATTE INTERO',
  },
  // 20823054 — UHT whole milk
  uht: {
    en: '',
    text: 'Latte intero UHT.',
  },
  // 4099200850863 — partially skimmed milk
  scremato: {
    en: '',
    text: 'latte parzialmente scremato',
  },
  // 8020537163506 — underscores around the token
  underscored: {
    en: '',
    text: '_latte_ UHT',
  },
  // 8004098260010 — eggs, one word
  uova: {
    en: 'Uova',
    text: 'Uova',
  },
  // 8002330010508 — fresh eggs
  uovaFresche: {
    en: '',
    text: 'Uova',
  },
  // 20051112 — pasteurized egg white
  albume: {
    en: '',
    text: "Albume d'uovo pastorizzato.",
  },
  // 8002790059192 — egg white, plural
  albumeUova: {
    en: '',
    text: 'Albume di UOVA da allevamento a terra pastorizzato',
  },
} as const

const OFF_NOT_DAIRY = {
  // 8003170023710 — dark chocolate; burro di cacao is cocoa butter
  cacao: {
    en: 'pasta di cacao, zucchero, burro di cacao, aroma naturale.',
    text: 'Pasta di cacao, zucchero, burro di cacao, aroma naturale.',
  },
  // 3229820796437 — almond drink. The product name says latte; the list does not.
  mandorlaDrink: {
    en: '',
    text: 'Acqua, zucchero di canna grezzo biologico, mandorle biologiche (2,8%), amido di riso biologico, sale marino.',
  },
  // 8019010289734 — biscuits without egg or milk. d'uva is grape, not uova.
  uva: {
    en: '',
    text: '*farina di grano tenero tipo "2" 74,7%, *zucchero d\'uva, *olio di semi di girasole, sale, *sciroppo di malto d\'orzo, *aroma naturale di vaniglia 0,1%, antiossidante: *estratti di rosmarino.',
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

test('vegan and plant-based flag Italian latte and uova when the list never says milk or egg', () => {
  for (const [name, label] of Object.entries(OFF_ITALIAN_DAIRY_OR_EGG)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /latte|uov[ao]/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of DAIRY_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'LATTE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'latte'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'crema di latte'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'cioccolato al latte'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Uova'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], "albume d'uovo"), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Latte, latte di cocco'), 'UNSAFE')
})

test('Italian plant milks and cocoa butter stay safe', () => {
  for (const [name, label] of Object.entries(OFF_NOT_DAIRY)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const plantPhrases = [
    'latte di soia',
    'Latte di Soia',
    'latte di cocco',
    'LATTE DI COCCO',
    'latte di cocco disidratato',
    'latte di mandorla',
    'latte di mandorle',
    'latte di avena',
    "latte d'avena",
    'latte d’avena',
    'latte di riso',
    'latte vegetale',
    'Latte vegetale di avena',
    'fermenti lattici',
    'caglio',
    "zucchero d'uva",
    'nuovo',
    'lattosio',
    'burro di cacao',
  ]
  for (const raw of plantPhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  assert.equal(statusFor(['vegan'], 'latte di cocco'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'Latte, latte di cocco'), 'UNSAFE')
})

test('English milk and egg still flag vegan and plant-based only', () => {
  for (const preference of DAIRY_DIETS) {
    assert.equal(statusFor([preference], 'salt, milk, cultures'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'salt, egg, water'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'salt, latte, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'Uova'), 'SAFE')
  assert.equal(statusFor(['halal'], 'Latte, crema di latte, fermenti lattici, sale, caglio'), 'SAFE')
  assert.equal(statusFor(['kosher'], "Albume d'uovo pastorizzato."), 'SAFE')
})

test('fit score flags latte and uova for vegan and plant-based only', () => {
  const names = ['Latte', 'fermenti lattici', 'sale', 'caglio']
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
    ["Albume d'uovo pastorizzato"]
  )
  assert.equal(eggWhite.goalConflicts.length > 0, true)
  assert.ok(eggWhite.preferencePenalty >= 20)

  const soy = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['latte di soia', 'acqua']
  )
  assert.deepEqual(soy.goalConflicts, [])
  assert.equal(soy.preferencePenalty, 0)

  const coconut = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['latte di cocco']
  )
  assert.deepEqual(coconut.goalConflicts, [])

  const cultures = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['fermenti lattici', 'sale']
  )
  assert.deepEqual(cultures.goalConflicts, [])

  const dairyOk = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['Uova', 'acqua']
  )
  assert.deepEqual(dairyOk.goalConflicts, [])
  assert.equal(dairyOk.preferencePenalty, 0)
})
