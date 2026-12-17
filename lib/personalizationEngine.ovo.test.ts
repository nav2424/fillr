import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese and Brazilian labels name eggs `ovo` / `ovos`. The safety
 * haystack keeps `ingredients_text_en` even when Open Food Facts stored that
 * field in Portuguese, and falls back to `ingredients_text` when the English
 * field is empty. English `egg` does not match. `galinha` does not match
 * `chicken`. Vegetarian, halal, and kosher allow eggs.
 */
const OFF_PORTUGUESE_EGG = {
  // 7896982100035 — whole eggs. English field is empty.
  extra: {
    en: '',
    text: 'Ovo',
  },
  // 7894000050027 — mayonnaise. English field is empty.
  // Sibling 7894000050034 already says "pasteurized egg" in English.
  hellmanns: {
    en: '',
    text: 'AGUA, OLEO VEGETAL, OVO PASTEURIZADO, AMIDO MODIFICADO, VINAGRE AÇUCAR, SAL CLORETO DE POTASSIO, SUCO DE LIMÃO, CONSERVADOR ACIDO SORBICO, ESTABILIZANTE GOMA XANTANA, ACIDULANTE ÁCIDO FOSFÓRICO SEQUESTRANTE EDTA CALCIO DISSODICO, CORANTE NATURAL PAPRICA AROMATIZANTE, ANTIOXIDANTES BHA, BALE ACIDO CITRICO.',
  },
  // 7891031412091 — mayonnaise. Yolk is gema de ovo, not egg.
  gema: {
    en: '',
    text: 'ÁGUA, ÓLEO VEGETAL DE SOJA, AMIDO MODIFICADO, VINAGRE, AÇÚCAR, SAL, GEMA DE OVO, SUCO DE LIMÃO, ACIDULANTE ÁCIDO L-LÁTICO, CONSERVANTE SORBATO DE POTASSIO, ESTABILIZANTES GOMA XANTANA E GOMA GUAR, AROMATIZANTE, SEQUESTRANTE EDTA CÁLCIO DISSÓDICO E ANTIOXIDANTES BHA E BHT.',
  },
  // 7891203010605 — rolls. ovo integral. leite is not this fix.
  bisnaga: {
    en: '',
    text: 'Farinha de trigo (ferro, ácido fólico), açúcar, gordura de palma, ovo integral, xarope de glicose, leite em pó integral, glúten, sal, sal light, lecitina de soja, estearoil-2-lactilactato de cálcio, propionato de cálcio, sorbato de potássio, ácido ascórbico',
  },
  // 7898416780028 — cassava biscuit. ovo em pó.
  cassini: {
    en: '',
    text: 'Amido modificado de mandioca, óleo vegetal, sal, soro de leite em pó e ovo em pó',
  },
  // 7898951850064 — egg pasta. Plural ovos. English field is empty.
  barilla: {
    en: '',
    text: 'Sêmola de trigo enriquecida com ferro e ácido fólico, ovos e corante natural cúrcuma. ALÉRGICOS: CONTÉM OVO E DERIVADOS DE TRIGO. PODE CONTER SOJA, CEVADA, CENTEIO, AVEIA E TRITICALE. CONTÉM GLÚTEN.',
  },
  // 5601312508632 — fresh eggs. galinha is not chicken.
  galinha: {
    en: '',
    text: 'OVOS DE GALINHA',
  },
  // 5604550007110 — pasteurized egg white. English field is still Portuguese.
  clara: {
    en: 'Clara de OVO de galinha.',
    text: 'Clara de OVO de galinha.',
  },
  // 7898067740020 — OFF wraps the known ingredient in underscores.
  underscore: {
    en: '',
    text: '_Ovo_',
  },
  // 5602691253328 — pudding. Plural inside underscores.
  pudim: {
    en: '',
    text: '_Leite_, _ovos_ pasteurizados (31%), açúcar e caramelo (água e açúcar).',
  },
  // 5601119286603 — vegetarian egg-white slices. Not vegan.
  vegalia: {
    en: '',
    text: 'Clara de ovo (44 %), água, óleo de girassol, espessantes (goma xantana, carragenina, algas Eucheuma transformadas, farinha de sementes de alfarroba), sal, fibra vegetal, reguladores de acidez (acetatos de sódio, lactato de potássio, ácido láctico), especiarias, extratos de especiarias, aromas, plantas aromáticas (0,2%), azeitonas verdes, dextrose, açúcar, estabilizador (cloreto de potássio), corante alimentar: concentrado de rábano vermelho, de maçã e de groselha.',
  },
  // 7896079816139 — nougat. clara de ovo is an ingredient, not only the allergen line.
  torrone: {
    en: '',
    text: 'Xarope de glicose, açúcar, amendoim torrado, clara de ovo pasteurizada, farinha de arroz, óleo de soja, aromatizante extrato natural de baunilha e emulsificante lecitina de soja. NÃO CONTÉM GLÚTEN. ALÉRGICOS: CONTÉM AMENDOIM E DERIVADOS DE OVO E SOJA. PODE CONTER CASTANHA DE CAJU, AVELA, AMENDOA E CASTANHA DO PARÁ.',
  },
  // 7891962027395 — panettone. manteiga is not butter.
  chocottone: {
    en: '',
    text: 'FARINHA DE TRIGO ENRIQUECIDA (FERRO, ÁCIDO FÓLICO), GOTAS DE CHOCOLATE AO LEITE, GORDURA VEGETAL, AÇÚCAR, OVO INTEGRAL, GEMA DE OVO, GLUCOSE, MANTEIGA, ÓLEO VEGETAL, SAL, EXTRATO DE MALTE, EMULSIFICANTE (MONO E DIGLICERÍDEOS DE ÁCIDOS GRAXOS), CONSERVADOR (PROPIONATO DE CÁLCIO), AROMATIZANTES, CORANTE SINTÉTICO IDÊNTICO AO NATURAL (BETA-CAROTENO).',
  },
} as const

const OFF_NOT_EGG = {
  // 7899970403569 — brand name Ovomaltine is not the word ovo. leite is not this fix.
  ovomaltine: {
    en: '',
    text: 'AÇÚCAR, OVOMALTINE® (AÇÚCAR, EXTRATO DE CEREAL (CEVADA E MALTE), GLUCOSE, CACAU EM PÓ, SAL, CANELA, EMULSIFICANTE (LECITINA DE SOJA), ANTIUMECTANTE (FOSFATO TRICÁLCICO), REGULADOR DE ACIDEZ (CARBONATO DE SODIO) E AROMATIZANTE), MASSA DE CACAU*, LEITE EM PÓ INTEGRAL, MANTEIGA DE CACAU, GORDURA VEGETAL, PERMEADO DE SORO DE LEITE EM PÓ, SORO DE LEITE EM PÓ, GORDURA ANIDRA DE LEITE, EMULSIFICANTES (LECITINA DE SOJA E POLIGLICEROL POLIRRICINOLEATO) E AROMATIZANTE.',
  },
} as const

const EGG_DIETS = ['vegan', 'plant_based'] as const
const EGG_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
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
      barcode: '7896982100035',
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

test('vegan and plant-based flag Portuguese ovo when the list never says egg', () => {
  for (const [name, label] of Object.entries(OFF_PORTUGUESE_EGG)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /ovos?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of EGG_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of EGG_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'OVO'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'ovos'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_Ovo_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_ovos_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'ovo em pó'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'ovo integral'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'gema de ovo'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'clara de ovo'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'albumina de ovo'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'OVOS DE GALINHA'), 'UNSAFE')
})

test('novo and Ovomaltine stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_NOT_EGG)) {
    const text = haystack(label)
    assert.match(text, /ovomaltine/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...EGG_DIETS, ...EGG_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const safePhrases = [
    'novo',
    'novos',
    'novamente',
    'de novo',
    'renovo',
    'Ovomaltine',
    'ovomaltine',
    'OVOMALTINE®',
    'uovo',
    'nuovo',
    'provolone',
    'ovoalbumina',
    'galinha',
    'gema',
    'clara',
    'manteiga',
  ]
  for (const raw of safePhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...EGG_DIETS, ...EGG_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English egg still flags vegan and plant-based only', () => {
  for (const preference of EGG_DIETS) {
    assert.equal(statusFor([preference], 'salt, pasteurized egg, oil'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'ovos'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Clara de ovo, água'), 'SAFE')
  assert.equal(statusFor(['halal'], 'OVO PASTEURIZADO'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'OVOS DE GALINHA'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'novo'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'Ovomaltine'), 'SAFE')
})

test('fit score flags ovo for vegan and plant-based only', () => {
  const names = ['Ovo', 'gema de ovo', 'água']
  for (const preference of EGG_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of EGG_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const brand = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Ovomaltine', 'açúcar', 'cacau em pó']
  )
  assert.deepEqual(brand.goalConflicts, [])
  assert.equal(brand.preferencePenalty, 0)

  const fresh = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['OVOS DE GALINHA']
  )
  assert.equal(fresh.goalConflicts.length > 0, true)
  assert.ok(fresh.preferencePenalty >= 20)

  const novo = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['novo', 'novos']
  )
  assert.deepEqual(novo.goalConflicts, [])
  assert.equal(novo.preferencePenalty, 0)
})
