import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Portuguese and Brazilian labels name cheese `queijo` / `queijos`. The safety
 * haystack keeps `ingredients_text_en` even when Open Food Facts stored that
 * field in Portuguese, and falls back to `ingredients_text` when the English
 * field is empty. English `cheese` does not match. Vegetarian, halal, and
 * kosher allow cheese.
 */
const OFF_PORTUGUESE_CHEESE = {
  // 7891999960054 — grated parmesan. English field empty. Sole cheese signal.
  parmesao: {
    en: '',
    text: 'Queijo parmesão, aglutinante celulose microcristalina e conservador ácido sórbico',
  },
  // 8435257051604 — quark. OFF wraps the known ingredient in underscores.
  quark: {
    en: '',
    text: '_Queijo_ Quark magro (93,4%), preparado sabor a framboesa (6,6%) [água, amido de milho modificado, aroma natural de framboesa, sumo concentrade de cenoura negra, edulcorantes (acessulfame K, aspartame)].',
  },
  // 7896036090893 — cheese salad dressing. English field empty.
  liza: {
    en: '',
    text: 'Água, óleo vegetal, queijo parmesão, queijo gorgonzola, vinagre, sal, açúcar, espessantes, conservantes, aromatizantes',
  },
  // 7897935301226 — cheese pastry. composto lácteo is not this fix.
  pastel: {
    en: '',
    text: 'Farinha de trigo, margarina, composto lácteo, queijo parmesão, goiabada, sal.',
  },
  // 7892840815912 — Doritos. Real cheese blend, not a flavor-only line.
  // soro de leite is not this fix.
  doritos: {
    en: '',
    text: 'Milho (Bacillus thuringiensis & Streptomyces viridochromogenes), oleo misto vegetal de palma e soja e preparado para salgadinho com queijos (maltodextrina, mistura de queijos queijo romano, queijo cheddar e queijo parmesão), sal açucar, cebola soro de leite, aiho, especiar (cravo pimenta prota, pimenta-branca e especia(cravo pimenta-prola cominho), oleo vegetal de grasso, realçadores de sabor: glutamate monossodico, inosinato dissódico e guanta dissódico, aromatizantes, acidulante ácido cítrico, corantes: caramelo IV e amarelo crepúsculo FCF e antunectarte dióxido de silicio].',
  },
} as const

const OFF_NOT_CHEESE = {
  // 7891103220869 — cheese-flavored bread. Aroma only.
  pao: {
    en: '',
    text: 'Fécula de mandioca, água, batata, mandioquinha, óleo vegetal de girassol, polvilho azedo, amido modificado de batata, sal marinho, espinafre em pó, beterraba em pó, extrato de levedura, linhaça-marrom, linhaça-dourada, gergelim, chia e aroma idêntico ao natural de queijo.',
  },
  // 5607047012833 — nachos. Aroma with cheese flavor, no dairy in the list.
  nachos: {
    en: '',
    text: 'Milho (72%), óleo de girassol, aroma com sabor a queijo (7%) (farinha de arroz, sal, aroma natural, cebola alho desidratado e especiarias',
  },
  // 7895000331833 — instant noodles. Cheese aroma only.
  noodles: {
    en: '',
    text: 'sal, açúcar, farinha de arroz, maltodextrina, especiarias (cebola, alho), aroma idêntico ao natural de queijo cheddar, aroma idêntico ao natural de queijo provolone, aroma idêntico ao natural de queijo parmesão, espessante goma guar, realçador de sabor glutamato monossódico, antiumectante fosfato tricálcico',
  },
  // 7622210533289 — parmesan-flavor snack. Allergens are gluten and soy.
  snack: {
    en: '',
    text: 'FARINHA DE TRIGO (ENRIQUECIDA COM FERRO E ÁCIDO FÓLICO), GORDURA VEGETAL, FLOCOS DE BATATA, CONDIMENTO PREPARADO SABOR QUEIJO PARMESÃO, AMIDO, AÇÚCAR INVERTIDO, SAL, EMULSIFICANTE (LECITINA DE SOJA), FERMENTO QUÍMICO (BICARBONATO DE AMÔNIO), MELHORADOR DE FARINHA (METABISSULFITO DE SÓDIO).',
  },
  // 7892840853240 — Fandangos. Ingredient list names cheese flavor, not cheese.
  fandangos: {
    en: '',
    text: 'Farinha de milho enriquecida com ferro e ácido fólico (Bacillus thuringiensis, Agrobacterium sp, Agrobacterium tumefaciens, Streptomyces viridochromogenes, Zea mays, Dicossoma sp, Sphingobium herbicidovorans), óleo vegetal de girassol, óleo misto vegetal de palma e soja, preparado para salgadinho sabor queijo (farinha de arroz, cloreto de potássio, sal, realçadores de sabor: glutamato monossódico, inosinato dissódico, guanilato dissódico, aromatizante, acidulante ácido cítrico, antiumectante dióxido de silício, corante urucum) e sal',
  },
} as const

const CHEESE_DIETS = ['vegan', 'plant_based'] as const
const CHEESE_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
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
      barcode: '7891999960054',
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

test('vegan and plant-based flag Portuguese queijo when the list never says cheese', () => {
  for (const [name, label] of Object.entries(OFF_PORTUGUESE_CHEESE)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /queijos?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of CHEESE_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of CHEESE_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'QUEIJO'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'queijos'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_Queijo_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], '_queijos_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'queijo parmesão'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'queijo processado sabor prato'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'pão de queijo'), 'UNSAFE')
})

test('cheese flavor and plant cheese stay safe for vegan and plant-based', () => {
  for (const [name, label] of Object.entries(OFF_NOT_CHEESE)) {
    const text = haystack(label)
    assert.match(text, /queijos?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of [...CHEESE_DIETS, ...CHEESE_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }

  const safePhrases = [
    'sabor queijo',
    'sabor a queijo',
    'aroma idêntico ao natural de queijo',
    'queijo vegano',
    'queijo vegetal',
    'queijo de soja',
    'Queijoveg',
    'leite',
    'manteiga',
    'iogurte',
  ]
  for (const raw of safePhrases) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...CHEESE_DIETS, ...CHEESE_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English cheese still flags vegan and plant-based only', () => {
  for (const preference of CHEESE_DIETS) {
    assert.equal(statusFor([preference], 'salt, cheddar cheese, oil'), 'UNSAFE', preference)
    assert.equal(statusFor([preference], 'queijo parmesão'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'Queijo parmesão, sal'), 'SAFE')
  assert.equal(statusFor(['halal'], 'queijo gorgonzola'), 'SAFE')
  assert.equal(statusFor(['kosher'], '_Queijo_ Quark'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'sabor queijo'), 'SAFE')
  assert.equal(statusFor(['vegan'], 'queijo vegano'), 'SAFE')
})

test('fit score flags queijo for vegan and plant-based only', () => {
  const names = ['Queijo parmesão', 'água']
  for (const preference of CHEESE_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of CHEESE_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const flavor = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['aroma idêntico ao natural de queijo', 'sal']
  )
  assert.deepEqual(flavor.goalConflicts, [])
  assert.equal(flavor.preferencePenalty, 0)

  const quark = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['_Queijo_ Quark magro']
  )
  assert.equal(quark.goalConflicts.length > 0, true)
  assert.ok(quark.preferencePenalty >= 20)

  const plant = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['queijo vegano', 'castanha']
  )
  assert.deepEqual(plant.goalConflicts, [])
  assert.equal(plant.preferencePenalty, 0)
})
