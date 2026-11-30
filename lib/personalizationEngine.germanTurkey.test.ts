import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * German turkey labels whose safety haystack never says turkey, chicken, or meat.
 * Confirmed on world.openfoodfacts.org. Bare "pute" is a separate OCR miss for
 * purée/pâte and must stay SAFE.
 */
const OFF_LABELS = {
  // 4056489115939 Putenbrustfilet Teilstück — ingredients are only this
  putenbrust: '100% Putenfleisch',
  // 4010352074501 Geflügel Salami — turkey is the only animal word
  salami: 'Putenfleisch - pflanzenfett (palm) - jodiertes speisesals - dextrose-',
  // 9100000009568 Putenschinken Natur — ingredients_text_en
  schinken:
    'Putenfleisch 82%, Wasser, Salz unjodiert, Stabilisatoren: Diphosphate, Triphosphate; Würze, Antioxidationsmittel: Natriumascobart, Gewürze, Gewürzextrakte, Konservierungsstoff: Natriumnitrit.',
  // 4001123535765 Putenwiener — Truthahnfleisch is the meat; "natürliches Aroma" is later and generic
  truthahn:
    'Truthahnfleisch(58%) aus Deutschland, Trinkwasser, Sonnenblumenöl, Kochsalz, Gewürze, Dextrose, Stabilisator Diphosphate Antioxidationsmittel Ascorbinsäure, natürliches Aroma, Konservierungsstoff: Natriumnitrit, Schafssaiting Rauch',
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
      barcode: '4056489115939',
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

test('vegan, vegetarian, and plant-based flag German turkey labels', () => {
  for (const [name, ingredients] of Object.entries(OFF_LABELS)) {
    const text = haystack(ingredients)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, /\b(chicken|beef|pork|lamb|turkey|meat)\b/i, name)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'Putengeschnetzeltes, Salz'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'Putenbrust, Salz'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'TRUTHAHNFLEISCH, Salz'), 'UNSAFE')
})

test('halal and kosher stay safe on German turkey labels', () => {
  for (const ingredients of Object.values(OFF_LABELS)) {
    const text = haystack(ingredients)
    for (const preference of RELIGIOUS_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${ingredients}`)
    }
  }
})

test('purée OCR, bare pute, and turkey flavor stay safe', () => {
  const safe = [
    // 3292070011315 houmous — "pute" is pâte de sésame
    'pois chiches 50% eau-huile de colza - pute de graines de sésame 6% oignons',
    // 5010482797867 yogurt — "pute" is purée
    'sugar, mango pieces (4%), mango pute, maize starch',
    // 9311367000499 tea — "pute vanilla" is pure vanilla
    'Black tea, Cinnamon, Ginger, Cloves, Black pepper, pute vanilla bean in unbleached paper tea bag.',
    'Pute, Salz',
    'Putenaroma, Salz',
    'Puten-Aroma, Salz',
    'Geschmack Putenfleisch, Salz',
    'Truthahnaroma, Salz',
    'Truthahn Geschmack, Salz',
    'putes and seals nutrients',
    'Wasser, Salz',
  ]
  for (const ingredientText of safe) {
    const text = haystack(ingredientText)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${ingredientText}`)
    }
  }
})

test('fit score flags Putenfleisch and ignores turkey flavor', () => {
  for (const preference of PLANT_DIETS) {
    const meat = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['100% Putenfleisch']
    )
    assert.equal(meat.goalConflicts.length > 0, true, preference)
    assert.ok(meat.preferencePenalty >= 20, preference)

    const flavour = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Putenaroma', 'Salz']
    )
    assert.deepEqual(flavour.goalConflicts, [], preference)
    assert.equal(flavour.preferencePenalty, 0, preference)
  }

  for (const preference of RELIGIOUS_DIETS) {
    const meat = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['100% Putenfleisch']
    )
    assert.deepEqual(meat.goalConflicts, [], preference)
    assert.equal(meat.preferencePenalty, 0, preference)
  }
})
