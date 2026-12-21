import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese and Brazilian labels name butter `manteiga` / `manteigas`. The
 * safety haystack keeps `ingredients_text_en` even when Open Food Facts stored
 * that field in Portuguese, and falls back to `ingredients_text` when the
 * English field is empty. English `butter` does not match. Vegetarian, halal,
 * and kosher allow butter.
 */
const OFF_PORTUGUESE_BUTTER = {
  // 5600145753912 — clarified butter. English field empty. Sole butter signal.
  clarificada: {
    en: '',
    text: '100% _MANTEIGA_ de vaca pasteurizada.',
  },
  // 7898939009187 — Brazilian ghee. English field empty.
  ghee: {
    en: '',
    text: 'manteiga, sal rosa do himalaia',
  },
  // 5603722502064 — spreadable butter. OFF wraps the known ingredient.
  barrar: {
    en: '',
    text: '_Manteiga_, água, _matéria gorda láctea_, amido modificado, sal: 1,2%, emulsionante: mono e diglicéridos de ácidos gordos, conservante: sorbato de potássio, corante: carotenos e aroma.',
  },
  // 5604260269648 — light salted butter. English field empty.
  light: {
    en: '',
    text: 'Água, manteiga, amido modificado de mandioca, sal (1,4%), fermentos lácteos, emulsionante (mono e diglicéridos de ácidos gordos), espessante (carboximetilcelulose de sódio), conservante (sorbato de potássio), corante (beta-caroteno), aroma natural.',
  },
  // 5601312063278 — butter almond biscuits. contém leite is not English milk.
  biscoitos: {
    en: '',
    text: 'Farinha de _trigo_, açúcar, _manteiga_ (13%) (contém _leite_), _amêndoas_ (8%), xarope de açúcar mascavado, sal, levedantes (carbonatos de sódio).',
  },
  // 5601009962204 — chocolate biscuit. Dairy manteiga plus manteiga de cacau.
  chocolate: {
    en: '',
    text: 'Farinha de trigo, açúcar, pasta de cacau, manteiga (contém leite) (7%), manteiga de cacau, xarope de glucose, manteiga clarificada (contém leite), levedantes (hidrogenocarbonato de amónio, difosfato dissócico, hidrogenocarbonato de sódio), leite magro em pó, emulsionante (lecitina de soja), sal.',
  },
} as const

const OFF_NOT_BUTTER = {
  // 5600744682279 — granola chocolate. Cocoa butter only.
  cacau: {
    en: '',
    text: 'ES: FLOCOS DE AVEIA.* (ISENTOS DE GLÚTEN), ÓLEO DE COCO*, AÇÚCAR DE COCO*, TRIGO SARRACENO*, CHOCOLATE* (10%) (CACAU, AÇÚCAR DE CANA*, MANTEIGA DE CACAU*, LECITINA DE SOJA*) AMÍDO DE MILHO*, SAL. * PROVENIENTE DE AGRICULTURA BIOLÓGICA CERTIFICADA.',
  },
  // 7896552906708 — coconut spread. Butter flavor only.
  coco: {
    en: '',
    text: 'Óleo de Óleo de coco, aromatizante idêntico ao natural de manteiga, sequestrante ácido cítrico.',
  },
  // 7891095008452 — microwave popcorn. Prepared butter flavor, no dairy butter.
  pipoca: {
    en: '',
    text: 'MILHO DE PIPOCA, GORDURA VEGETAL, SAL, PREPARADO SABOR MANTEIGA (ÓLEO VEGETAL, AROMATIZANTE, REGULADOR DE ACIDEZ ÁCIDO ACÉTICO, CORANTES NATURAIS (CÚRCUMA, URUCUM))',
  },
  // 5601151070758 — butter beans, not dairy butter.
  feijao: {
    en: '',
    text: 'Feijão manteiga, água, sal.',
  },
  // 8719200265363 — Becel plant spread. Haystack keeps flavor and comparison copy.
  becel: {
    en: '',
    text: 'BECEL SABOR A MANTEIGA Creme para barrar a 75% Ingredientes: óleos vegetais (colza, girassol), água, gordura de coco, preparado de fava, emulsionante (lecitina de girassol), sal (0,9%), aroma natural, corante (caroteno), vitaminas A, B1 e D. 100% à base de vegetais. Pode ser consumido por veganos. Adequado para barrar, cozinhar, levar ao forno. 87% menos impacto climático do que a manteiga*. 58% menos gordura saturada do que a manteiga. *Ferramenta de avaliação do ciclo de vida (desenvolvido pela Quantis) a comparar Becel e a manteiga láctea em Portugal (2024). Ver www.becel.pt Ómega 3 e 6 contribuem para a manutenção de níveis normais de colesterol. A ingestão diária recomendada para manter níveis saudáveis de colesterol é de 2g de ómega 3 (ácido alfa-linolênico) e 10g de ómega 6 (ácido linoleico) por dia. 2 porções (2x 10g) de Becel por dia percorrem um longo caminho para atender a essas recomendações. Consuma Becel como parte de uma dieta e estilo de vida saudáveis. Upfield Portugal (Sales) Unipessoal, Lda Marinhas D. Pedro 2690-361 Sta. Iria de Azóia Upfield www.becel.pt CLIMATE FOOTPRINT 0.26KG COEQ/1000 LACTOSE SEM ☑ En - d Hi - d Pr Sa Vi Vi Vi Ór Ó In N-LA 8 719200 265363 > V',
  },
} as const

const BUTTER_DIETS = ['vegan', 'plant_based'] as const
const BUTTER_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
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
      barcode: '5600145753912',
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

test('vegan and plant-based flag Portuguese manteiga when the list never says butter', () => {
  for (const [name, label] of Object.entries(OFF_PORTUGUESE_BUTTER)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /manteigas?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of BUTTER_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of BUTTER_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'MANTEIGA'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'manteigas'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_Manteiga_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_manteigas_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'manteiga clarificada'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'manteiga concentrada'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], '1% manteiga'), 'UNSAFE')
})

test('butter flavor, plant butter, and butter beans stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_NOT_BUTTER)) {
    const text = haystack(label)
    assert.match(text, /manteigas?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...BUTTER_DIETS, ...BUTTER_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const safePhrases = [
    'sabor manteiga',
    'sabor a manteiga',
    'sabor de manteiga',
    'preparado sabor manteiga',
    'aroma idêntico ao natural de manteiga',
    'aromatizante idêntico ao natural de manteiga',
    'manteiga de cacau',
    'manteiga de amendoim',
    'manteiga de coco',
    'manteiga vegetal',
    'manteiga vegana',
    'feijão manteiga',
    'leite',
    'queijo',
    'iogurte',
  ]
  for (const raw of safePhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...BUTTER_DIETS, ...BUTTER_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English butter still flags vegan and plant-based only', () => {
  for (const preference of BUTTER_DIETS) {
    assert.equal(statusFor([preference], 'salt, butter, oil'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'manteiga, sal'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Manteiga, água'), 'SAFE')
  assert.equal(statusFor(['halal'], 'manteiga clarificada'), 'SAFE')
  assert.equal(statusFor(['kosher'], '_Manteiga_'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'sabor manteiga'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'manteiga de cacau'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'Farinha, manteiga de cacau, manteiga'), 'UNSAFE')
})

test('fit score flags manteiga for vegan and plant-based only', () => {
  const names = ['Manteiga', 'água']
  for (const preference of BUTTER_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of BUTTER_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const flavor = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['aroma idêntico ao natural de manteiga', 'sal']
  )
  assert.deepEqual(flavor.goalConflicts, [])
  assert.equal(flavor.preferencePenalty, 0)

  const clarified = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['_MANTEIGA_ de vaca pasteurizada']
  )
  assert.equal(clarified.goalConflicts.length > 0, true)
  assert.ok(clarified.preferencePenalty >= 20)

  const cocoa = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['manteiga de cacau', 'açúcar']
  )
  assert.deepEqual(cocoa.goalConflicts, [])
  assert.equal(cocoa.preferencePenalty, 0)
})
