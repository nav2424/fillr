import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Labels whose safety haystack is the local meat name. None of these contain
 * chicken, beef, pork, lamb, turkey, or the word meat, so the English list
 * stays SAFE until the local name is recognized.
 */
const OFF_LABELS = {
  // 0204232005950 Diced Venison — ingredients_text_en is this word
  venison: 'Venison',
  // 0736622103804 ground venison
  groundVenison: 'Ground venison',
  // 5508297730068
  dicedVenison: 'DICED VENISON',
  // 00455183 Venison Leg/Steaks
  venisonThyme: 'Venison, Thyme',
  // 4052485406149 Hähnchenbrustfilet Innenfilet
  haehnchen: '100% Hähnchen-Brustfleisch',
  // 4006374962278 Hähnchen Schenkel
  schenkel: 'Hähnchen Schenkel mit Rückenstück, HKL A, frisch',
  // 4004860513409 local list is one compound; the English field is the pack word
  oberkeule: 'Hähnchenoberkeulenfleisch 97%, Speisesalz, Gewürze, Kräuter, Dextrose, Gewürzextrakt.',
  haehnchenPack: 'PFANNEN YROS HÄHNCHEN',
  // 4000404012636 Geflügel-Cocktail-Würstchen
  huhn: '80% Geflügelfleisch (Pute, Huhn) Trinkwasser, Sonnenblumenöl, Speisesalz',
  // 4069365930151 Maishendl Filetstücke — English field is this German list
  huhnerfleisch: 'Hühnerfleisch, Speisesalz, Rapsöl, Maltodextrin, Dextrose, Paprika',
  // 13251212512540123508 ingredients are only this word
  volaille: 'volaille',
  // 7610195034891 civet — animal signal is Rehfleisch (champignons omitted; "ham" is a separate false hit)
  rehfleisch: 'Rehfleisch 42%, Wasser, Kochsalz',
  // 0811374032609 Black Rainbow Rush — deer antler is the only animal word
  deer: 'Citrulline Malate, Deer Antler Velvet, Senactiv',
} as const

const PLANT_DIETS = ['vegan', 'vegetarian', 'plant_based'] as const
const RELIGIOUS_DIETS = ['halal', 'kosher'] as const

function haystack(ingredients: string): string {
  return extractEnglishIngredientHaystackForSafety({
    ingredients_text: ingredients,
    ingredients_text_en: ingredients,
  })
}

function scan(ingredientText: string): ScanResult {
  return {
    product: {
      id: 'p',
      barcode: '0204232005950',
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

test('vegan, vegetarian, and plant-based flag venison, poultry, and deer labels', () => {
  for (const [name, ingredients] of Object.entries(OFF_LABELS)) {
    const text = haystack(ingredients)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, /\b(chicken|beef|pork|lamb|turkey|meat)\b/i, name)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'Maishähnchen, Salz'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'HAHNCHEN'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'Haehnchenbrust, Salz'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Huhnerfleisch, Salz'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'Huhnsalat, Salz'), 'UNSAFE')
})

test('halal and kosher stay safe on poultry, venison, and deer labels', () => {
  for (const ingredients of Object.values(OFF_LABELS)) {
    const text = haystack(ingredients)
    for (const preference of RELIGIOUS_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${ingredients}`)
    }
  }
})

test('flavor names, reindeer moss, and lookalikes stay safe', () => {
  const safe = [
    'venison flavour, salt',
    'venison flavor, salt',
    'Hähnchenaroma, Salz',
    'Hähnchen-Aroma, Salz',
    'Hähnchen Geschmack, Salz',
    'Geschmack Hähnchen, Salz',
    'arôme volaille, sel',
    'saveur volaille, sel',
    'arôme de volaille, sel',
    'reindeer moss, salt',
    'schuhnummer',
    'gooseberry jam, sugar',
    'champignons, sel',
    'Rotwein, Wasser',
    'eau, sel',
    'orange rind, sugar',
  ]
  for (const ingredientText of safe) {
    const text = haystack(ingredientText)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${ingredientText}`)
    }
  }
})

test('fit score flags the meat gap and ignores venison flavour', () => {
  for (const preference of PLANT_DIETS) {
    const venison = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Venison']
    )
    assert.equal(venison.goalConflicts.length > 0, true, preference)
    assert.ok(venison.preferencePenalty >= 20, preference)

    const flavour = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['venison flavour', 'salt']
    )
    assert.deepEqual(flavour.goalConflicts, [], preference)
    assert.equal(flavour.preferencePenalty, 0, preference)
  }

  for (const preference of RELIGIOUS_DIETS) {
    const venison = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Venison']
    )
    assert.deepEqual(venison.goalConflicts, [], preference)
    assert.equal(venison.preferencePenalty, 0, preference)
  }
})
