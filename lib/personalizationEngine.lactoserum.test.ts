import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * French whey labels whose safety haystack never says whey, lactose, milk, or lait.
 * The accent in lactosérum blocks the English "lactose" token.
 * Confirmed on world.openfoodfacts.org. Vegetarian, halal, and kosher still allow dairy.
 * Microbial lactase is not whey and must stay SAFE.
 */
const OFF_LACTOSERUM = {
  // 5404017407138 — whey protein, English field is still the French list
  strawberry: {
    en: 'Protéines de lactosérum 90,8% [concentré de protéines de lactosérum, isolat de protéines de lactosérum, lécithine de tournesol], inuline, arôme, E412, E415, E162, chlorure de potassium, E955, poudre naturelle de fraise',
    text: 'Protéines de lactosérum 90,8% [concentré de protéines de lactosérum, isolat de protéines de lactosérum, lécithine de tournesol], inuline, arôme, E412, E415, E162, chlorure de potassium, E955, poudre naturelle de fraise',
  },
  // 8719881034869
  isolateChocolate: {
    en: 'Isolat de protéine de lactosérum, lecithine de tournesol, poudre de cacao, gomme xanthane, sucralose',
    text: 'Isolat de protéine de lactosérum, lecithine de tournesol, poudre de cacao, gomme xanthane, sucralose',
  },
  // 3608393164858
  pureWhey: {
    en: "isolats de protéines de lactosérum, lécithines de soja et tournesol, extrait de café, arôme naturel, gomme d'acacia, glycosides de steviol",
    text: "isolats de protéines de lactosérum, lécithines de soja et tournesol, extrait de café, arôme naturel, gomme d'acacia, glycosides de steviol",
  },
  // 8435635717221 — lactase enzyme is not a lactose hit; the isolate is the only dairy word
  lowLactoseIsolate: {
    en: 'Isolat de protéine de lactosérum, lecithine de soja, arômes, colorant rouge de betterave, enzyme lactase (Tolerase® L), édulcorant sucralose.',
    text: 'Isolat de protéine de lactosérum, lecithine de soja, arômes, colorant rouge de betterave, enzyme lactase (Tolerase® L), édulcorant sucralose.',
  },
  // 6191307402643
  biscuit: {
    en: "Farine, huile de palme, maltitol, protéines, flocon d'avoine, lactosérum en poudre, cacao en poudre, bicarbonate de sodium,",
    text: "Farine, huile de palme, maltitol, protéines, flocon d'avoine, lactosérum en poudre, cacao en poudre, bicarbonate de sodium,",
  },
  // 8004800002877
  wafers: {
    en: 'Farine de blé, sucre, huile de coco, cacao maigre en poudre (11% dans le fourrage), lactosérum en poudre, émulsifiants : lécithine de soja, sel, poudres à lever : carbonate acide de sodium, extrait de vanille.',
    text: 'Farine de blé, sucre, huile de coco, cacao maigre en poudre (11% dans le fourrage), lactosérum en poudre, émulsifiants : lécithine de soja, sel, poudres à lever : carbonate acide de sodium, extrait de vanille.',
  },
  // 8710398527691
  chips: {
    en: "maïs, l'huile de colza, arôme de piment doux, sucre, lactosérum en poudre, cétates de sodium, acide malique, glutamate monosodique, 5'-ribonucléotides disodiques, sel, poudre d'oignon, protéines végétales hydrolysées, arômes , chlorure de potassium, poudre d'ail, extrait de paprika",
    text: "maïs, l'huile de colza, arôme de piment doux, sucre, lactosérum en poudre, cétates de sodium, acide malique, glutamate monosodique, 5'-ribonucléotides disodiques, sel, poudre d'oignon, protéines végétales hydrolysées, arômes , chlorure de potassium, poudre d'ail, extrait de paprika",
  },
  // 5410126521535
  spiceBread: {
    en: "Farine de seigle 40%, fibre de racine de chicorée, saylitol, érythritol, stabilisant (glycérol, épices, huile de tournesol, poudres à lever (carbonate acide de sodium, diphosphate disodique), lactosérum en poudre. contenir des traces de: fruits à coque.",
    text: "Farine de seigle 40%, fibre de racine de chicorée, saylitol, érythritol, stabilisant (glycérol, épices, huile de tournesol, poudres à lever (carbonate acide de sodium, diphosphate disodique), lactosérum en poudre. contenir des traces de: fruits à coque.",
  },
  // 4061459487961 — German sour whey, French translation is the only matching token
  molke: {
    en: "Pasteurisierte Sauermolke, Mangopüree (3.5%), Passionsfruchtsaft (2.5%), Zitronensaftkonzentrat, Süssungsmittel: Aspartam, Verdickungsmittel: Pektin, Aroma, enthält eine Phenyalaninquelle. Ingrédients: Lactosérum pasteurisé, pulpe de mangue 3.5%, concentré de fruit de la passion 1.5%, jus de citron concentré, édulcorant: aspartame (contient une source de phénylalanine), épaississant: pectine, arôme",
    text: 'Pasteurisierte Sauermolke, Mangopüree (3.5%), Passionsfruchtsaft (2.5%), Zitronensaftkonzentrat, Süssungsmittel: Aspartam, Verdickungsmittel: Pektin, Aroma, enthält eine Phenyalaninquelle.',
  },
} as const

const PLANT_DIETS = ['vegan', 'plant_based'] as const
const DAIRY_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
const ALREADY_COVERED = /whey|\blactose\b|\bmilk\b|\blait\b|casein|caséine/i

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
      barcode: '5404017407138',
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

test('vegan and plant-based flag French lactosérum labels that never say lactose or whey', () => {
  for (const [name, label] of Object.entries(OFF_LACTOSERUM)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, ALREADY_COVERED, name)
    assert.match(text, /lactosérum/i, name)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'LACTOSÉRUM'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'lactosérums en poudre'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Isolat de protéine de lactosérum'), 'UNSAFE')
})

test('halal rum is a whole word, so durum wheat and lactosérum stay halal', () => {
  const pasta = {
    // 8032764330217 — only durum wheat and water
    penne: {
      en: 'Durum wheat semolina, water. durum wheat semolina pasta.',
      text: 'Durum wheat semolina, water. durum wheat semolina pasta.',
    },
    // 8076809547802
    tricolore: {
      en: 'Durum wheat semolina pasta (durum wheat semolina, water) 33.3%, durum wheat semolina pasta with tomato (durum wheat semolina, tomato semi-concentrate (8%*), water) 33.3%, durum wheat semolina pasta with spinach (durum wheat semolina, water, dehydrated spinach (0.6%*)) 33.3%.',
      text: 'Durum wheat semolina pasta (durum wheat semolina, water) 33.3%, durum wheat semolina pasta with tomato (durum wheat semolina, tomato semi-concentrate (8%*), water) 33.3%, durum wheat semolina pasta with spinach (durum wheat semolina, water, dehydrated spinach (0.6%*)) 33.3%.',
    },
  }
  for (const [name, label] of Object.entries(pasta)) {
    const text = haystack(label)
    assert.match(text, /durum/i, name)
    assert.doesNotMatch(text, /(?<!\p{L})rum(?!\p{L})/iu, name)
    assert.equal(statusFor(['halal'], text), 'SAFE', name)
    assert.equal(statusFor(['vegan'], text), 'SAFE', name)
    assert.equal(statusFor(['kosher'], text), 'SAFE', name)
  }
  assert.equal(statusFor(['halal'], 'serum'), 'SAFE')
  assert.equal(statusFor(['halal'], 'dark rum'), 'UNSAFE')
  assert.equal(statusFor(['halal'], 'Rum extract'), 'UNSAFE')
  assert.equal(statusFor(['halal'], 'vanilla rum, sugar'), 'UNSAFE')
  assert.equal(statusFor(['halal'], 'rum'), 'UNSAFE')
})

test('lactase and unaccented lactose stay on their existing diets', () => {
  const notWhey = [
    'enzyme lactase (Tolerase L), édulcorant sucralose',
    'sucre, inuline, arôme, lécithine de tournesol',
    'eau, sucre',
  ]
  for (const text of notWhey) {
    for (const preference of [...PLANT_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${text}`)
    }
  }

  // Unaccented lactoserum already contains the lactose token.
  assert.equal(statusFor(['vegan'], 'proteines de lactoserum'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'whey protein isolate'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'whey protein isolate'), 'SAFE')
  assert.equal(statusFor(['halal'], 'lactose'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'lactosérum en poudre'), 'SAFE')
})

test('fit score flags lactosérum for plant diets and ignores it for dairy-ok diets', () => {
  const whey = ['Protéines de lactosérum 90,8%']
  for (const preference of PLANT_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      whey
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of DAIRY_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      whey
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const lactase = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['enzyme lactase']
  )
  assert.deepEqual(lactase.goalConflicts, [])
  assert.equal(lactase.preferencePenalty, 0)
})
