import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese and Brazilian labels name milk `leite`. The safety haystack keeps
 * `ingredients_text_en` even when Open Food Facts stored that field in
 * Portuguese, and falls back to `ingredients_text` when the English field is
 * empty. English `milk` does not match. `creme` does not match `cream`.
 * Vegetarian, halal, and kosher allow milk, so they do not use this token.
 * Plant milks (`leite de coco` and the other plant bases) stay SAFE.
 */
const OFF_PORTUGUESE_MILK = {
  // 7898958872458 — whole-milk yogurt. English field is still Portuguese.
  integralYogurt: {
    en: 'Leite integral, leite desnatado,  fermento lácteo.',
    text: 'Leite integral, leite desnatado,  fermento lácteo.',
  },
  // 7896034610017 — UHT whole milk. English field omits the later "CONTÉM LEITE" line.
  parmalat: {
    en: 'Leite integral e estabilizantes (citrato de sódio, trifosfato de sódio, monofosfato de sódio e difosfato de sódio).',
    text: 'Leite integral e estabilizantes (citrato trissódico, trifosfato pentassódico, di-hidrogenofosfato de sódio e difosfato dissódico). ALÉRGICOS: CONTÉM LEITE. PODE CONTER SOJA. CONTÉM LACTOSE. NÃO CONTÉM GLÚTEN.',
  },
  // 7896259412861 — whole milk. English field is empty.
  integral: {
    en: '',
    text: 'Leite integral, vitaminas (C, A e D) e estabilizantes (citrato de sódio, trifosfato de sódio, difosfato de sódio e monofosfato de sódio).',
  },
  // 7896623100011 — pasteurized whole milk, one clause.
  xando: {
    en: '',
    text: 'Leite integral homogeneizado',
  },
  // 7891164027315 — skim milk.
  desnatado: {
    en: 'leite desnatado, estabilizantes: citrato de sódio (INS 331iii), trifosfato de sódio (INS 451i), mono fosfato monossódico (INS 339i) e difosfato dissódico (INS 450i).',
    text: 'leite desnatado, estabilizantes: citrato de sódio (INS 331iii), trifosfato de sódio (INS 451i), mono fosfato monossódico (INS 339i) e difosfato dissódico (INS 450i).',
  },
  // 7898080640222 — cream plus whey powder plus skim milk powder.
  creme: {
    en: '',
    text: 'Creme de leite, soro de leite em pó, leite em pó desnatado, celulose microcristalina, goma xantana, carboximetilcelulose sódica, carragena, trifosfato de sódio, citrato de sódio, monofosfato monossódico, difosfato dissódico',
  },
  // 7891030300306 — milk blend. Later "gordura vegetal" is vegetable fat, not plant milk.
  mistura: {
    en: 'Ingredientes: Leite integral, soro de leite, gordura vegetal, creme de leite cru, soro de leite em pó, espessantes celulose microcristalina, goma xantana, carboximetilcelulose sódica, carragena, estabilizante fosfato dissódico.',
    text: 'Ingredientes: Leite integral, soro de leite, gordura vegetal, creme de leite cru, soro de leite em pó, espessantes celulose microcristalina, goma xantana, carboximetilcelulose sódica, carragena, estabilizante fosfato dissódico.',
  },
  // 7896294901757 — doce de leite. lactase is not lactose.
  doce: {
    en: '',
    text: 'Leite pasteurizado e/ou leite em pó reconstituído, açúcar, xarope de glicose, amido de milho modificado, enzima lactase, estabilizante (citrato de sódio), regulador de acidez (bicarbonato de sódio) e conservante (sorbato de potássio).',
  },
} as const

const OFF_PLANT_MILK = {
  // 7898910048006 — coconut milk. English field is empty. Sole signal is leite de coco.
  coco: {
    en: '',
    text: 'Leite de coco, água tratada, estabilizante (INS 412, INS 415), conservadores (INS 211, INS 223, INS 330).',
  },
  // 7898962286029 — coconut dulce. Ingredient line is leite de coco.
  // The stored absence claim is "N\uFFFD CONTEM LACTOSE" (ã saved as U+FFFD).
  // That word lactose is an existing vegan token, so the full blob is not a
  // sole-signal leite case. The clause below is the ingredient list.
  cocoClause: {
    en: 'Leite de coco, acucar, glucose e amido modificado.',
    text: 'Leite de coco, acucar, glucose e amido modificado.',
  },
} as const

const DULCE_COCO_STORED =
  'angeaoren hasta/dias.\nIngredientes: Leite de coco, acucar, glucose e amido modificado.\nIngredientes: Leche de coco, azucar, alucosa y almidon modificado.\nNAO CONTEM GLUTEN, N\uFFFDO CONTEM LACTOSE\nNO CONTIENE GLUTEN. NO CONTIENE LACTOSA.'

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
      barcode: '7898958872458',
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

test('vegan and plant-based flag Portuguese leite when the list never says milk', () => {
  for (const [name, label] of Object.entries(OFF_PORTUGUESE_MILK)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /leites?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of DAIRY_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'LEITE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'leites'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_leite_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'leite em pó'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'creme de leite'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'soro de leite'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'doce de leite'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'arroz com leite'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'chocolate ao leite'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'leite de vaca'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'Leite integral, leite de coco'), 'UNSAFE')
})

test('plant milks stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_PLANT_MILK)) {
    const text = haystack(label)
    assert.match(text, /leite de coco/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const plantPhrases = [
    'leite de coco',
    'Leite de Coco',
    'leite de cocos',
    'leite de coco em pó',
    'extrato de leite de coco',
    'leite de soja',
    'leite de aveia',
    'leite de arroz',
    'leite de amêndoa',
    'leite de amêndoas',
    'leite de amendoa',
    'leite de amendoas',
    'Leite de Amêndoas',
    'leite de castanha',
    'leite de castanha-de-caju',
    'leite de castanha de caju',
    'leite de caju',
    'leite vegetal',
    'Leite Vegetal',
    'fermento lácteo',
    'enzima lactase',
    'ácido láctico',
    'acido lactico',
    'deleite',
    'gordura vegetal',
  ]
  for (const raw of plantPhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  // 7898962286029 stores the ingredient line plus a corrupted absence claim
  // whose ã is U+FFFD. The existing lactose token matches that claim.
  // Dropping that token leaves leite de coco, which stays SAFE.
  const stored = haystack({ en: DULCE_COCO_STORED, text: DULCE_COCO_STORED })
  assert.match(stored, /Leite de coco/)
  assert.match(stored, /lactose/i)
  const withoutLactoseWord = stored.replace(/lactose/gi, 'lactosa')
  assert.doesNotMatch(withoutLactoseWord, /lactose/i)
  for (const preference of DAIRY_DIETS) {
    assert.equal(statusFor([preference], withoutLactoseWord), 'SAFE', preference)
  }
})

test('English milk and lactose still flag vegan and plant-based only', () => {
  for (const preference of DAIRY_DIETS) {
    assert.equal(statusFor([preference], 'salt, milk, cultures'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'açúcar, lactose'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Leite integral, fermento lácteo'), 'SAFE')
  assert.equal(statusFor(['halal'], 'creme de leite, soro de leite'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'doce de leite'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'enzima lactase'), 'SAFE')
})

test('fit score flags leite for vegan and plant-based only', () => {
  const names = ['Leite integral', 'leite desnatado', 'fermento lácteo']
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

  const coconut = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Leite de coco', 'água tratada']
  )
  assert.deepEqual(coconut.goalConflicts, [])
  assert.equal(coconut.preferencePenalty, 0)

  const mixed = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['Leite integral', 'leite de coco']
  )
  assert.equal(mixed.goalConflicts.length > 0, true)
  assert.ok(mixed.preferencePenalty >= 20)

  const cultures = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['fermento lácteo']
  )
  assert.deepEqual(cultures.goalConflicts, [])
  assert.equal(cultures.preferencePenalty, 0)
})
