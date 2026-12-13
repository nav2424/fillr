import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * French labels name yogurt `yaourt` / `yogourt` and dairy solids `laitière`.
 * The safety haystack keeps that text when Open Food Facts has no English
 * translation. English `yogurt` and `milk` do not match.
 * Vegetarian, halal, and kosher allow dairy, so they do not use these tokens.
 * `ferments de yaourt` on a soy base and `arôme yaourt` stay SAFE.
 */
const OFF_FRENCH_DAIRY = {
  // 5412971063406 — whole yogurt, live cultures, no other dairy word
  entier: {
    en: 'Yaourt entier aux ferments vivants.',
    text: 'Yaourt entier aux ferments vivants.',
  },
  // 5412971106622 — whole yogurt with pomegranate
  grenade: {
    en: 'Yaourt entier aux fermentés vivants, jus de grenade 10,8%, sucre de canne, jus de betterave rouge concentré. Stabilisant: pectine, farine de graine de caroube',
    text: 'Yaourt entier aux fermentés vivants, jus de grenade 10,8%, sucre de canne, jus de betterave rouge concentré. Stabilisant: pectine, farine de graine de caroube',
  },
  // 5701638110110 — ayran; yogurt is the only dairy word
  ayran: {
    en: 'Yaourt ,eau,sel,E466,E440,E410,E412',
    text: 'Yaourt ,eau,sel,E466,E440,E410,E412',
  },
  // 5900643030226 — chocolate-chip yogurt
  chocolat: {
    en: 'Yaourt au bille de chocolat',
    text: 'Yaourt au bille de chocolat',
  },
  // 3367651008517 — tuna sandwich; the sauce is 3.1% yaourt and the English field never says yogurt
  sandwich: {
    en: "INGRÉDIENTS: Pain de mie cinq graines 50% (farine de blé 30%, eau, graines de tournesol 1.8%, huile de colza, sucre, levure, graines de lin brun 0.7%, graines de lin jaune 0.7%, graines de millet 0.7%, sel, graines de pavot 0.45%, graines de sarrasin 0.2%, gluten de blé), thon listao au naturel 18% (thon listao, eau, sel), sauce yaourt et herbes 16% (huile de colza, eau, yaourt 3.1%, vinaigre d'alcool, amidon, sucre, jaune d'ceuf, herbes de Provence 0.16%, sel, épaississant: gomme guar), carotte pasteurisée en saumure vinaigrée (carotte, eau, vinaigre d'alcool, sel), salade, tomates mi - séchées assaisonnées 3% (tomates semi déshydratées 2.9%, huile de colza, sel, origan, ail).",
    text: "INGRÉDIENTS: Pain de mie cinq graines 50% (farine de blé 30%, eau, graines de tournesol 1.8%, huile de colza, sucre, levure, graines de lin brun 0.7%, graines de lin jaune 0.7%, graines de millet 0.7%, sel, graines de pavot 0.45%, graines de sarrasin 0.2%, gluten de blé), thon listao au naturel 18% (thon listao, eau, sel), sauce yaourt et herbes 16% (huile de colza, eau, yaourt 3.1%, vinaigre d'alcool, amidon, sucre, jaune d'ceuf, herbes de Provence 0.16%, sel, épaississant: gomme guar), carotte pasteurisée en saumure vinaigrée (carotte, eau, vinaigre d'alcool, sel), salade, tomates mi - séchées assaisonnées 3% (tomates semi déshydratées 2.9%, huile de colza, sel, origan, ail).",
  },
  // 7610411003700 — Swiss yogourt; the fat phrase is lactique, not lactose
  yogourt: {
    en: 'Yogourt nature (3.5% de matière grasse dans la partie lactique)',
    text: 'Yogourt nature (3.5% de matière grasse dans la partie lactique)',
  },
  // 0068100895957 — cream cheese; modified dairy solids, no milk/cheese/yogurt word
  creamCheese: {
    en: 'SUBSTANCES LAITIÈRES MODIFIÉES, EAU, AMIDON DE MAÏS, SEL, MALTODEXTRINE DE MAÏS, CULTURE BACTÉRIENNE, CITRATE DE SODIUM, ACIDE LACTIQUE, GOMME DE CAROUBE, MONO ET DIGLYCÉRIDES, SORBATE DE POTASSIUM, PROPIONATE DE CALCIUM, GOMME XANTHANE, GOMME DE GUAR, ARÔME NATUREL. PEUT CONTENIR: ACIDE SORBIQUE.',
    text: 'SUBSTANCES LAITIÈRES MODIFIÉES, EAU, AMIDON DE MAÏS, SEL, MALTODEXTRINE DE MAÏS, CULTURE BACTÉRIENNE, CITRATE DE SODIUM, ACIDE LACTIQUE, GOMME DE CAROUBE, MONO ET DIGLYCÉRIDES, SORBATE DE POTASSIUM, PROPIONATE DE CALCIUM, GOMME XANTHANE, GOMME DE GUAR, ARÔME NATUREL. PEUT CONTENIR: ACIDE SORBIQUE.',
  },
  // 0055000209120 — KitKat ice cream; coconut oil is not dairy, substances laitières are
  kitkat: {
    en: "Dessert glacé : Substances laitières modifiées, Sucres (sucre, glucose), Huile de noix de coco, Mono - et diglycérides, Gomme de cellulose, Monostéarate de propylèneglycol, Gomme de caroube, Carraghénine, Colorant caramel, Arômes naturels et artificiels (contiennent du céleri), Enrobage : Huile de noix de coco, Huile de palme, Sucre, Morceaux de gaufrettes (farine de blé, sucre, huile de soya, sel, lécithine de soya), Cacao, Substances laitières modifiées, Chocolat non sucré, Lécithine de soya, Arôme naturel, Peut contenir : Arachides, Noix",
    text: "Dessert glacé : Substances laitières modifiées, Sucres (sucre, glucose), Huile de noix de coco, Mono - et diglycérides, Gomme de cellulose, Monostéarate de propylèneglycol, Gomme de caroube, Carraghénine, Colorant caramel, Arômes naturels et artificiels (contiennent du céleri), Enrobage : Huile de noix de coco, Huile de palme, Sucre, Morceaux de gaufrettes (farine de blé, sucre, huile de soya, sel, lécithine de soya), Cacao, Substances laitières modifiées, Chocolat non sucré, Lécithine de soya, Arôme naturel, Peut contenir : Arachides, Noix",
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
      barcode: '5412971063406',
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

test('vegan and plant-based flag French yaourt, yogourt, and laitière when the list never says yogurt or milk', () => {
  for (const [name, label] of Object.entries(OFF_FRENCH_DAIRY)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /yaourts?|yogourts?|laiti[eè]res?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of DAIRY_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'YAOURT'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'yaourts'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'yogourts'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'produit laitier'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'arôme yaourt, yaourt 3%'), 'UNSAFE')
})

test('yogurt cultures, yogurt flavor, and plain lait stay safe for these tokens', () => {
  const staySafe = [
    // 5411188130345 — soy mango alternative; the only yaourt is the culture
    "base de soja (eau, fèves de soja décortiquées (13,9%)), sucre, mangue (5%), jus de fruit de la passion à base de jus concentré, stabilisant (pectines), correcteurs d'acidité (citrates de sodium, acide citrique), phosphate tricalcique, sel marin, antioxygènes (extrait riche en tocophérols, esters d'acides gras de l'acide ascorbique), arômes, vitamines (B2, B12, D2), ferments de yaourt (S. thermophilus, L. bulgaricus).",
    'ferments de yaourt',
    'ferment de yaourt',
    'FERMENTS DE YAOURT',
    // 3683080673172 uses this flavor line; egg yolks on that label are a separate miss
    'huile de colza, eau, arôme yaourt, ciboulette',
    'arôme yaourt',
    'arôme de yaourt',
    "arôme d'yaourt",
    'goût de yaourt',
    'saveur yaourt',
    'parfum de yogourt',
    'flavour yaourt',
    'lait',
    'acide lactique',
    'lactique',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...DAIRY_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English yogurt still flags vegan and plant-based only', () => {
  for (const preference of DAIRY_DIETS) {
    assert.equal(statusFor([preference], 'salt, yogurt, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'salt, yaourt, cultures'), 'SAFE')
  assert.equal(statusFor(['halal'], 'substances laitières, eau'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, yogurt, cultures'), 'SAFE')
})

test('fit score flags yaourt and laitière for vegan and plant-based only', () => {
  const names = ['Yaourt entier aux ferments vivants', 'pectine']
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

  const culture = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['base de soja', 'ferments de yaourt (S. thermophilus, L. bulgaricus)']
  )
  assert.deepEqual(culture.goalConflicts, [])
  assert.equal(culture.preferencePenalty, 0)

  const flavor = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['huile de colza', 'arôme yaourt']
  )
  assert.deepEqual(flavor.goalConflicts, [])
  assert.equal(flavor.preferencePenalty, 0)

  const solids = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['plant_based'], goal: '' },
    ['SUBSTANCES LAITIÈRES MODIFIÉES', 'eau', 'sel']
  )
  assert.equal(solids.goalConflicts.length > 0, true)
  assert.ok(solids.preferencePenalty >= 20)

  const dairyOk = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['SUBSTANCES LAITIÈRES MODIFIÉES', 'eau']
  )
  assert.deepEqual(dairyOk.goalConflicts, [])
  assert.equal(dairyOk.preferencePenalty, 0)
})
