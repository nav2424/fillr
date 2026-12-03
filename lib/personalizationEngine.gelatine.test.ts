import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * French gelatin labels whose safety haystack never says "gelatin" or "gelatine".
 * Confirmed on world.openfoodfacts.org. The accent in gélatine blocks the English token.
 * "porcine" is not the word pork. Underscores around poisson hide it from the fish token.
 * Gélifiant (agar) is a plant gelling agent and must stay SAFE.
 */
const OFF_GELATINE = {
  // 3179142056583 — the list is only this
  feuille: {
    en: '',
    text: 'Feuille de gélatine alimentaire porcine biologique.',
  },
  // 3564700463048
  feuilles: {
    en: '',
    text: "Gélatine d'origine porcine. Gélatine propre à la consommation humaine.",
  },
  // 3162050016015
  porcine: {
    en: '',
    text: "Gélatine alimentaire d'origine porcine",
  },
  // 3179142054398
  poudre: {
    en: '',
    text: "Gélatine alimentaire d'origine porcine.",
  },
  // 3256225731978
  feuilleHumaine: {
    en: '',
    text: "Gélatine alimentaire en feuille d'origine porcine destinée à la consommation humaine",
  },
  // 4056489612827
  allemagne: {
    en: '',
    text: "Gélatine alimentaire d'origine porcine (Origine : Allemagne, Pays-Bas*) *Selon approvisionnement.",
  },
  // 5602477842463 — no pork word at all
  ananas: {
    en: '',
    text: 'Sucre, gélatine (18%), correcteurs d\'acidité (acide fumarique, citrates de sodium et acide citrique), arôme (sulfites), sel, antioxydant (acide ascorbique - Vitamine C), colorant (curcumine) et édulcorant (glycosides de stéviol issus de Stevia)',
  },
  // 3700105257572 — poisson is wrapped, so the fish token does not see it
  poisson: {
    en: '',
    text: 'gélatine de _poisson_',
  },
} as const

const HARD_DIETS = ['vegan', 'vegetarian', 'plant_based', 'kosher', 'halal'] as const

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
      barcode: '3179142056583',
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

test('diets that reject gelatin flag French gélatine labels that never say gelatin', () => {
  for (const [name, label] of Object.entries(OFF_GELATINE)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, /gelatin/i, name)
    assert.doesNotMatch(text, /\bpork\b|\bfish\b/i, name)
    assert.match(text, /gélatine/i, name)
    for (const preference of HARD_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'GÉLATINE'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Gélatine alimentaire'), 'UNSAFE')
  assert.equal(statusFor(['kosher'], 'gélatines'), 'UNSAFE')
  assert.equal(statusFor(['halal'], 'Sucre, gélatine (18%), arôme'), 'UNSAFE')
})

test('agar and the English gelatin token stay on their existing diets', () => {
  const plantGels = [
    // 3179142054428
    { en: 'gélifiant : agar-agar (e406),', text: 'Gélifiant : agar-agar (E406).' },
    // 3256225731961
    { en: '', text: 'Gélifiant : agar-agar.' },
    // 3162050035108
    { en: '', text: "agar-agar issu de l'agriculture biologique." },
    { en: 'pectin', text: 'pectin' },
    { en: 'eau, sucre', text: 'eau, sucre' },
  ]
  for (const label of plantGels) {
    const text = haystack(label)
    for (const preference of HARD_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${text}`)
    }
  }

  // English gelatin is already unsafe where the unaccented token exists.
  // Halal still ignores that English token (separate from this accent fix).
  assert.equal(statusFor(['halal'], 'sugar, corn syrup, gelatin, citric acid'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'sugar, corn syrup, gelatin, citric acid'), 'UNSAFE')
  assert.equal(statusFor(['kosher'], 'gelatine'), 'UNSAFE')
})

test('fit score flags gélatine and ignores agar', () => {
  for (const preference of HARD_DIETS) {
    const sheets = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ["Gélatine alimentaire d'origine porcine"]
    )
    assert.equal(sheets.goalConflicts.length > 0, true, preference)
    assert.ok(sheets.preferencePenalty >= 20, preference)

    const agar = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Gélifiant : agar-agar (E406)']
    )
    assert.deepEqual(agar.goalConflicts, [], preference)
    assert.equal(agar.preferencePenalty, 0, preference)
  }

  const halalEnglish = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['halal'], goal: '' },
    ['gelatin']
  )
  assert.deepEqual(halalEnglish.goalConflicts, [])
  assert.equal(halalEnglish.preferencePenalty, 0)
})
