import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * French labels name cheese `fromage`. The safety haystack keeps that text when
 * Open Food Facts has no English translation. English `cheese` does not match.
 * Vegetarian, halal, and kosher allow dairy, so they do not use this token.
 * `arôme fromage` and `goût de fromage` stay SAFE.
 */
const OFF_FROMAGE = {
  // 5420030622921 — olives stuffed with fresh cheese cubes
  olives: {
    en: 'Olives vertes dénoyautées 70%, sel, huile de colza, cubes de fromage frais 30%, herbes et épices',
    text: 'Olives vertes dénoyautées 70%, sel, huile de colza, cubes de fromage frais 30%, herbes et épices',
  },
  // 3760325483465 — spinach soup, goat cheese is the only dairy word
  veloute: {
    en: "Eau, pomme de terre*°, épinard*° (17%), fromage de chèvre*°(7%), sel°.\n* ingrédient issu de l'agriculture biologique. ° origine France.",
    text: "Eau, pomme de terre*°, épinard*° (17%), fromage de chèvre*°(7%), sel°.\n* ingrédient issu de l'agriculture biologique. ° origine France.",
  },
  // 3537580709667 — herb sauce, 34% fresh cheese
  sauce: {
    en: "SAUCE AU FROMAGE FRAIS, FINES HERBES ET AIL Ingrédients: Fromage frais 34%, eau, huile de colza, échalote 3,9%, ciboulette 3,4%, vinaigre d'alcool, persil 1,9%, ail 1%, farine de riz, fibre de lin, sel, poivre.",
    text: "SAUCE AU FROMAGE FRAIS, FINES HERBES ET AIL Ingrédients: Fromage frais 34%, eau, huile de colza, échalote 3,9%, ciboulette 3,4%, vinaigre d'alcool, persil 1,9%, ail 1%, farine de riz, fibre de lin, sel, poivre.",
  },
  // 4062300462236 — HiPP cheese rings, 7% grated hard cheese
  hipp: {
    en: "Farine complète de millet*, farine de blé*, farine de maïs*, farine complète d'épeautre* (blé*), farine complète d'orge*, fromage à pâte dur râpé* 7%, vitamine B1.",
    text: "Farine complète de millet*, farine de blé*, farine de maïs*, farine complète d'épeautre* (blé*), farine complète d'orge*, fromage à pâte dur râpé* 7%, vitamine B1.",
  },
  // 5059697772221 — White Stilton with mango, still written as fromage
  stilton: {
    en: 'White Stilton® fromage, mangue séchée (17%), gingembre séché (10%), sorbate de potassium',
    text: 'White Stilton® fromage, mangue séchée (17%), gingembre séché (10%), sorbate de potassium',
  },
  // 8410076483256 — barbecue tortilla chips; cheese powder is not a flavor phrase
  nachips: {
    en: "grains de maïs (72,2%), huile de tournesol, assaisonnement (7%) (sucre, sel, farine de riz, extrait de levure, levure en poudre, poudre chili (épices (poivron, cumin), origan, sel, ail), épices (poivre noir, paprika), oignon en poudre, ail en poudre, tomate en poudre, arômes naturels, acidifiant (acide citrique), huile de tournesol, colorant (caramel ammoniacal), antioxydant (extrait de romarin), fromage en poudre).",
    text: "grains de maïs (72,2%), huile de tournesol, assaisonnement (7%) (sucre, sel, farine de riz, extrait de levure, levure en poudre, poudre chili (épices (poivron, cumin), origan, sel, ail), épices (poivre noir, paprika), oignon en poudre, ail en poudre, tomate en poudre, arômes naturels, acidifiant (acide citrique), huile de tournesol, colorant (caramel ammoniacal), antioxydant (extrait de romarin), fromage en poudre).",
  },
  // 9310988012348 — corn chips, cheese powder beside vegetable oil
  ccs: {
    en: 'Maïs, huile végétale, sel, poudre de fromage, sucre, poudre de légumes (oignon, tomate, ail), exhausteur de goût (E621, E35), fécule de maïs, E330, E331, E327, épices, colorant naturel (extrait de paprika).',
    text: 'Maïs, huile végétale, sel, poudre de fromage, sucre, poudre de légumes (oignon, tomate, ail), exhausteur de goût (E621, E35), fécule de maïs, E330, E331, E327, épices, colorant naturel (extrait de paprika).',
  },
  // 3270160875344 — Picard vegetable soup with 2.6% cheese
  picard: {
    en: 'Eau, pâté blé complet15%, tomate10.5%, courgette 7% pulpe de tomate 6,2% carotte 5.7% fromage 2.6% oignon grillé 1.7%, huile d olive extra, fibre de pois, sel, amidon de riz, ail.',
    text: 'Eau, pâté blé complet15%, tomate10.5%, courgette 7% pulpe de tomate 6,2% carotte 5.7% fromage 2.6% oignon grillé 1.7%, huile d olive extra, fibre de pois, sel, amidon de riz, ail.',
  },
  // 4000915104707 — basil pesto with hard cheese; HTML quotes are stripped
  pesto: {
    en: 'Huile de tournesol&quot;, basilic&quot; (33%), fromage à pâte dure&quot;, noix de cajou“, vinaigre de vin blanc&quot;, huile d\'olive&quot;, ail&quot;, sel marin, flocons de pommes de terre&quot;, jus de citron concen - trẻ&quot; (*= issu de l\'agriculture biologique).',
    text: 'Huile de tournesol&quot;, basilic&quot; (33%), fromage à pâte dure&quot;, noix de cajou“, vinaigre de vin blanc&quot;, huile d\'olive&quot;, ail&quot;, sel marin, flocons de pommes de terre&quot;, jus de citron concen - trẻ&quot; (*= issu de l\'agriculture biologique).',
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
      barcode: '5420030622921',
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

test('vegan and plant-based flag French fromage when the list never says cheese', () => {
  for (const [name, label] of Object.entries(OFF_FROMAGE)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /fromages?/i, name)
    assert.doesNotMatch(text, ENGLISH_DAIRY_OR_MEAT, name)
    for (const preference of CHEESE_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of CHEESE_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'FROMAGE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'fromages'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'goût fromage [fromage en poudre, sel]'), 'UNSAFE')
})

test('cheese flavor, fromagerie, and diets that allow dairy stay safe', () => {
  const staySafe = [
    // 5099678303211 — cheddar & spring onion crisps; cheese is only a flavor name
    "pommes de terre, huile de tournesol, arôme oignon (oignon en poudre, levure en poudre, dextrose, sel, arômes (soja), exhausteur de goût [e621]. arôme fumé), arôme fromage (exhausteur de goût [e621], colorant [caramel ammoniace",
    'arôme fromage',
    'arôme de fromage',
    "arôme d'fromage",
    'arômes de fromage',
    'goût fromage',
    'goût de fromage',
    'GOÛT FROMAGE',
    'saveur fromage',
    'saveurs fromage',
    'parfum de fromage',
    'flavour fromage',
    'flavor fromage',
    'base arômatisante fromage [sel, maltodextrine]',
    'base aromatisant fromage',
    'fromagerie',
    'affiné en fromagerie',
    'fromager',
    'fromagère',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...CHEESE_DIETS, ...CHEESE_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English cheese still flags vegan and plant-based only', () => {
  for (const preference of CHEESE_DIETS) {
    assert.equal(statusFor([preference], 'salt, cheese, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['vegetarian'], 'salt, fromage, cultures'), 'SAFE')
  assert.equal(statusFor(['halal'], 'salt, fromage, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, cheese, cultures'), 'SAFE')
})

test('fit score flags fromage for vegan and plant-based only', () => {
  const names = ['cubes de fromage frais', 'sel', 'huile de colza']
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
    ['pommes de terre', 'huile de tournesol', 'arôme fromage (exhausteur de goût [e621], colorant)']
  )
  assert.deepEqual(flavor.goalConflicts, [])
  assert.equal(flavor.preferencePenalty, 0)

  const dairy = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['fromage de chèvre', 'sel']
  )
  assert.deepEqual(dairy.goalConflicts, [])
  assert.equal(dairy.preferencePenalty, 0)
})
