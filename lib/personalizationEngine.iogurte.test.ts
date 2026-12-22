import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese and Brazilian labels name yogurt `iogurte` / `iogurtes`. The
 * safety haystack keeps `ingredients_text_en` even when Open Food Facts stored
 * that field in Portuguese, and falls back to `ingredients_text` when the
 * English field is empty. English `yogurt` / `yoghurt` does not match.
 * Vegetarian, halal, and kosher allow yogurt.
 */
const OFF_PORTUGUESE_YOGURT = {
  // 5601050036572 — Greek strawberry yogurt. English field empty.
  morango: {
    en: '',
    text: 'Iogurte açucarado (82%) [leite pasteurizado, nata pasteurizada, açúcar (6%), leite em pó desnatado e fermentos láticos] e preparado de morango (18%) [morango (65%), açúcar, água, amido modificado, concentrados de cenoura, maçã e cenoura negra, aroma natural, espessantes (pectinas e goma xantana) e reguladores de acidez (citratos de sódio e ácido cítrico)].',
  },
  // 5601312503347 — Mythos Greek passion-fruit yogurt. English field empty.
  maracuja: {
    en: '',
    text: 'Iogurte açucarado batido (82%) [LEITE pasteurizado desnatado (Origem: Portugal), nata (LEITE), açúcar (6,3%), LEITE em pó desnatado, proteínas do LEITE e fermentos LÁCTEOS] e preparado de maracujá (18%) [maracujá (40,8%) (polme e sumo obtido a partir de um produto concentrado), água, açúcar, amido, espessante (pectinas e goma de guar), regulador de acidez( citrato de sódio), agente de endurecimento (citrato de cálcio) e conservante (sorbato de potássio)].',
  },
  // 5601009971985 — Chocopintas. OFF wraps the known ingredient.
  chocopintas: {
    en: '',
    text: '_Iogurte_ natural açúcarado (86%): _leite_ magro pasteurizado, açúcar (3,9%), _nata_ pasteurizada, _leite_ em pó magro reconstituído, proteínas do _leite_, fermentos lácticos. Discos recheados com chocolate (14%): açúcar, manteiga de cacau, pasta de cacau, _leite_ em pó, concentrado de frutos e vegetais (uva, rabanete, graselha-negra, limão, beterraba, extracto de cártamo, malte de _cevada_, concentrado de algas), agentes de revestimento (goma arábica, goma laca, cera de carnaúba, cera de abelhas), amido de arroz, emulsionante (lecitinas).',
  },
  // 8435250297955 — vanilla yogurt bites. English field empty.
  baunilha: {
    en: '',
    text: 'Iogurte com sabor a baunilha (89%): leite magro pasteurizado (77%), nata, leite em pó magro, açúcar, proteínas do leite, aromas naturais, fermentos lácteos. Pastilhas recheadas com chocolate de leite (11%): açúcar, leite em pó magro, pasta de cacau, manteiga de cacau, xarope de glucose desidratado, farinha de trigo, soro de leite em pó, óleo de manteiga, óleos vegetais (palma e shea), amido, emulsionante (lecitinas), corantes (vermelho de beterraba, carotenos, curcumina), concentrado de spirulina, agentes de revestimento (cera de carnaúba, cera de abelhas branca), concentrados de vegetais (cártamo, rabanete), extrato de malte de cevada.',
  },
  // Portuguese fruit-yogurt list. Dairy signal is the word iogurte itself.
  magro: {
    en: '',
    text: 'Iogurte magro, ananás, açúcar, sumo de ananás obtido a partir de um produto concentrado, xarope de glicose-frutose, concentrado de cártamo, amido modificado de milho ceroso, espessante: pectinas; regulador de acidez: citratos de sódio; estabilizador: cloreto de cálcio; aroma.',
  },
} as const

const OFF_NOT_DAIRY_YOGURT = {
  // 4065019143557 — soy ferment. Culture line only.
  soja: {
    en: '',
    text: 'Água, _feijão-de-soja_ (11,6%), açúcar, amido modificado de milho amido de batata, sais de cálcio do ácido ortofosfórico (cálcio), aroma natural, reguladores de acidez (ácido cítrico, citratos de sódio, sais de cálcio do ácido cítrico (cálcio), concentrado vegetal (cenoura), sal marinho, espessante (goma de alfarroba), vagem de baunilha moída, vitamina B12 (cianocobalamina), vitamina D (ergocalciferol), riboflavina (vitamina B2), culturas de iogurte.',
  },
} as const

const YOGURT_DIETS = ['vegan', 'plant_based'] as const
const YOGURT_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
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
      barcode: '5601050036572',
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

test('vegan and plant-based flag Portuguese iogurte when the list never says yogurt', () => {
  for (const [name, label] of Object.entries(OFF_PORTUGUESE_YOGURT)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /iogurtes?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of YOGURT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of YOGURT_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'IOGURTE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'iogurtes'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_Iogurte_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_iogurtes_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'iogurte magro'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'iogurte em pó'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Iogurte com sabor a baunilha'), 'UNSAFE')
})

test('yogurt flavor, plant yogurt, and yogurt cultures stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_NOT_DAIRY_YOGURT)) {
    const text = haystack(label)
    assert.match(text, /iogurtes?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...YOGURT_DIETS, ...YOGURT_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const safePhrases = [
    'sabor iogurte',
    'sabor a iogurte',
    'sabor de iogurte',
    'preparado sabor iogurte',
    'aroma de iogurte',
    'aromatizante idêntico ao natural de iogurte',
    'iogurte de soja',
    'iogurte de coco',
    'iogurte de aveia',
    'iogurte vegetal',
    'iogurte vegano',
    'culturas de iogurte',
    'cultura de iogurte',
    'leite',
    'queijo',
    'manteiga',
  ]
  for (const raw of safePhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...YOGURT_DIETS, ...YOGURT_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English yogurt still flags vegan and plant-based only', () => {
  for (const preference of YOGURT_DIETS) {
    assert.equal(statusFor([preference], 'low fat yogurt, sugar'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'iogurte, açúcar'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Iogurte, açúcar'), 'SAFE')
  assert.equal(statusFor(['halal'], 'iogurte magro'), 'SAFE')
  assert.equal(statusFor(['kosher'], '_Iogurte_'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'sabor a iogurte'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'iogurte de soja'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'Farinha, iogurte de soja, iogurte'), 'UNSAFE')
})

test('fit score flags iogurte for vegan and plant-based only', () => {
  const names = ['Iogurte magro', 'açúcar']
  for (const preference of YOGURT_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.ok(hit.goalConflicts.length > 0, preference)
  }
  for (const preference of YOGURT_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(miss.goalConflicts.length, 0, preference)
  }

  const plant = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['iogurte de soja', 'açúcar']
  )
  assert.equal(plant.goalConflicts.length, 0)

  const cultures = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['culturas de iogurte', 'açúcar']
  )
  assert.equal(cultures.goalConflicts.length, 0)
})
