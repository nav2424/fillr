import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Swedish cheese lists animal rennet as `löpe` or `ostlöpe`. The safety
 * haystack is not translated, and English `rennet` does not match. Microbial
 * coagulants stay SAFE for vegetarian. Halal and kosher do not use these
 * tokens. Bare `ystenzym` stays unmatched.
 */
const OFF_SWEDISH_RENNET = {
  // 7393720091513 — Allerum Herrgård. English field is still Swedish.
  allerum: {
    en: 'Ingredienser: Pastöriserad mjölk, salt (1,2 %), syrningskultur, löpe. Ytskiktet är behandlat med konserveringsmedel E202. 1400',
    text: 'Ingredienser: Pastöriserad mjölk, salt (1,2 %), syrningskultur, löpe. Ytskiktet är behandlat med konserveringsmedel E202. 1400',
  },
  // 7310861081005 — Västerbottensost. English field is still Swedish.
  vasterbotten: {
    en: 'INGREDIENSER & INFO Ingredienser: Pastöriserad norrländsk mjölk, salt, mjölksyrakultur, löpe, konserveringsmedel E202, E235 och E25',
    text: 'INGREDIENSER & INFO Ingredienser: Pastöriserad norrländsk mjölk, salt, mjölksyrakultur, löpe, konserveringsmedel E202, E235 och E25',
  },
  // 7340083406133 — Grana Padano 12 Månader. English field is still Swedish.
  granaPadano: {
    en: 'GRANA PADANO HARDOST. FETTHALT 29%. INGREDIENSER Mjölk, salt, löpe, konservering - smedel (lysozym (från ägg)). NÄRINGSVÄRDE PER 100G Energi 1654 kJ/',
    text: 'Mjölk, salt, löpę, konserveringsmedel (lysozym (från ägg)).',
  },
  // 7318690503071 — Pastasås Ricotta & Pecorino. English field is still Swedish.
  pastaSauce: {
    en: 'Tomater, lök, ricotta (vassle, fårmjölk, salt, löpe), solrosolja, Pecorino Romano PDO (fårmjölk, salt, löpe), socker, salt, koncentrerad citronjuice, extra virgin olivolja, vitlök.',
    text: 'Tomater, lök, ricotta (vassle, fårmjölk, salt, löpe), solrosolja, Pecorino Romano PDO (fårmjölk, salt, löpe), socker, salt, koncentrerad citronjuice, extra virgin olivolja, vitlök.',
  },
  // 7391835916820 — Basilika Pesto. English field is still Swedish and uses ostlöpe.
  basilPesto: {
    en: 'Basilika** (37%), extra virgin olivolja (26%), valnötter**, cashewnötter** pecorinoost** (5%) (mjölk, ostlöpe, salt), pinjenötter ** parmigiano reggianoost** (2%) (mölk, ostipe, salt), havssalt, vitiök*',
    text: 'Basilika** (37%), extra virgin olivolja* (26%), valnötter**, cashewnötter**, pecorinoost** (5%) (mjolk, ostlöpe, salt), pinjenötter, ** parmigiano reggianoost** (2%) (mjölk, ostöpe, salt), havssalt, vitlök',
  },
} as const

const RENNET_DIETS = ['vegan', 'vegetarian', 'plant_based'] as const
const RENNET_OK_DIETS = ['halal', 'kosher'] as const
const ENGLISH_RENNET_OR_MEAT =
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
      barcode: '7393720091513',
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

test('vegan, vegetarian, and plant-based flag Swedish löpe when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_SWEDISH_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /löpe/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'salt, löpe, syrningskultur'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'LÖPE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'animalisk ostlöpe'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'kalvlöpe'), 'UNSAFE')
})

test('microbial and vegetarian Swedish löpe stay safe for vegetarian', () => {
  const staySafe = [
    // 7340083481116 — mozzarella pizza with microbial löpe
    'Vetemjöl, vatten, mozzarellaost i skivor 13% (mjölk, salt, mikrobiellt ystenzym), riven mozzarellaost 7,9% (mjölk, salt, syrningskultur, mikrobiologiskt löpe), ost (mjölk, salt syrningskultur, mikrobiologiskt löpe)',
    'mikrobiologiskt löpe',
    'mikrobiellt löpe',
    'vegetabiliskt löpe',
    'vegetariskt löpe',
    'utan löpe',
    'ystenzym',
    'mikrobiellt ystenzym',
    'envelope',
    'slope',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: '',
    text: 'Pastöriserad mjölk, salt, syrningskultur, mikrobiologiskt löpe',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, löpe, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, ostlöpe, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologiskt löpe'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologiskt löpe, löpe'), 'UNSAFE')
})

test('fit score flags löpe and ostlöpe for rennet-rejecting diets only', () => {
  for (const names of [
    ['löpe', 'syrningskultur', 'salt'],
    ['ostlöpe', 'salt'],
  ]) {
    for (const preference of RENNET_DIETS) {
      const hit = buildProfileMatches(
        { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
        names
      )
      assert.equal(hit.goalConflicts.length > 0, true, `${preference} ${names[0]}`)
      assert.ok(hit.preferencePenalty >= 20, `${preference} ${names[0]}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      const miss = buildProfileMatches(
        { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
        names
      )
      assert.deepEqual(miss.goalConflicts, [], `${preference} ${names[0]}`)
      assert.equal(miss.preferencePenalty, 0, `${preference} ${names[0]}`)
    }
  }

  const microbial = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['mikrobiologiskt löpe', 'salt']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
