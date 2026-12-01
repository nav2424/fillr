import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Bee-honey labels whose safety haystack never says "honey".
 * Confirmed on world.openfoodfacts.org. Vegetarian eats honey.
 * Honigmelone is honeydew melon. Plant syrups (agave, date, palm, cane) are not bee honey.
 */
const OFF_HONEY = {
  // 4260042313452 — ingredients are only this
  waldhonig: { en: 'Waldhonig', text: 'Waldhonig' },
  // 4010355217479
  waldhonigBio: {
    en: 'Waldhonig*. *aus biologischer Landwirtschaft',
    text: 'Waldhonig*. *aus biologischer Landwirtschaft',
  },
  // 4056489643463
  blueten: { en: 'Blütenhonig', text: 'Blütenhonig' },
  // 5701116214521
  danish: { en: 'Dänischer Blütenhonig', text: 'Dänischer Blütenhonig' },
  // 3237850005733 — honey is the only animal word; the aroma is generic
  akazie: {
    en: 'Akazienhonig 94,8%, Sommertrüffel (Tuber aestivum Vitt.) 5%, natürliches Aroma 0,2%',
    text: 'Akazienhonig 94,8%, Sommertrüffel (Tuber aestivum Vitt.) 5%, natürliches Aroma 0,2%',
  },
  // 4311596429783 — no English field; German list is "Honig"
  imker: { en: '', text: 'Honig' },
  // 3088541005231 — English field is the untranslated French word
  miel: { en: 'Miel', text: 'Mélange de miels' },
  // 3256228975096
  miels: { en: 'Miel (mélangé de miels)', text: 'Miel (mélange de miels : voir origine des miels ci-dessous)' },
  // 8480000154361
  mielDot: { en: 'Miel.', text: 'Miel.' },
  // 8026924014901
  miele: { en: 'Miele Millefiori', text: 'Miele Millefiori' },
} as const

const PLANT_DIETS = ['vegan', 'plant_based'] as const
const ALLOWED_DIETS = ['vegetarian', 'halal', 'kosher'] as const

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
      barcode: '4260042313452',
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

test('vegan and plant-based flag honey labels that never say honey', () => {
  for (const [name, label] of Object.entries(OFF_HONEY)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, /honey/i, name)
    assert.match(text, /honig|miel|miele/i, name)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'WALDHONIG'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Bienenhonig'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'miel de fleurs'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], "miel d'acacia"), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'miel de cannelle'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'mieles de flores'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'graines de tournesol, miel *, sel'), 'UNSAFE')
})

test('vegetarian, halal, and kosher stay safe on honey labels', () => {
  for (const label of Object.values(OFF_HONEY)) {
    const text = haystack(label)
    for (const preference of ALLOWED_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${text}`)
    }
  }
})

test('honeydew melon and plant syrups stay safe for vegan', () => {
  const safe = [
    // 4000007084580 — ingredients_text_en is empty; the list is honeydew melon
    { en: '', text: 'Honigmelone.' },
    { en: 'Honigmelone', text: 'Honigmelone' },
    { en: 'HONIGMELONE', text: 'HONIGMELONE' },
    { en: 'Honigmelonen', text: 'Honigmelonen' },
    { en: 'Kunsthonig', text: 'Kunsthonig' },
    { en: 'Miel de Agave', text: 'Miel de Agave' },
    { en: "miel d'agave", text: "miel d'agave" },
    { en: 'miel de dattes', text: 'miel de dattes' },
    { en: 'miel de dátiles', text: 'miel de dátiles' },
    { en: 'miel de palma', text: 'miel de palma' },
    { en: 'miel de canne', text: 'miel de canne' },
    { en: 'miel de caña', text: 'miel de caña' },
    { en: "miel d'érable", text: "miel d'érable" },
    { en: 'savia de palma, glucosa, sacarosa, jugo de coco', text: 'savia de palma, glucosa, sacarosa, jugo de coco' },
    { en: "100% sirop d'agave", text: "100% sirop d'agave" },
    { en: 'Wasser, Salz', text: 'Wasser, Salz' },
  ]
  for (const label of safe) {
    const text = haystack(label)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${text}`)
    }
  }
})

test('fit score flags bee honey and ignores honeydew and agave syrup', () => {
  for (const preference of PLANT_DIETS) {
    const honey = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Waldhonig']
    )
    assert.equal(honey.goalConflicts.length > 0, true, preference)
    assert.ok(honey.preferencePenalty >= 20, preference)

    const melon = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Honigmelone']
    )
    assert.deepEqual(melon.goalConflicts, [], preference)
    assert.equal(melon.preferencePenalty, 0, preference)

    const agave = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ["miel d'agave"]
    )
    assert.deepEqual(agave.goalConflicts, [], preference)
  }

  for (const preference of ALLOWED_DIETS) {
    const honey = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Miele Millefiori']
    )
    assert.deepEqual(honey.goalConflicts, [], preference)
    assert.equal(honey.preferencePenalty, 0, preference)
  }
})
