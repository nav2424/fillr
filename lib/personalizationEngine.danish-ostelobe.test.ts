import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Danish cheese lists animal rennet as `osteløbe`, `ostelobe`, or `oste - løbe`.
 * The safety haystack is not translated, and English `rennet` does not match.
 * Danish dairy words such as `mælk` also miss English `milk`. Microbial
 * coagulants stay SAFE for vegetarian. Halal and kosher do not use these tokens.
 */
const OFF_DANISH_RENNET = {
  // 5715348153886 — Queso Manchego. English field is still Danish.
  manchego: {
    en: 'QUESO MANCHEGO BOB 37% FEDT/50+. Fåremælksost. Fast. Modnet 9 mdr. INGREDIENSER: Pasteuriseret Manchega fåremælk 98%, salt, konserveringsmiddel (E 1105 æg), animalsk osteløbe, mælkesyrekultur. Skorpen bør ikke spises. Vakuumpakket. OPBEVARING: Ved højst +8°C. Efter åbning: 15 dage. EMBALLAGE: Sorteres som plast KUNDESERVICE: Coop Danmark A/S, DK-2620 Albertslund, www.coop.dk Fremstillet for Coop a',
    text: 'QUESO MANCHEGO BOB 37% FEDT/50+. Fåremælksost. Fast. Modnet 9 mdr. INGREDIENSER: Pasteuriseret Manchega fåremælk 98%, salt, konserveringsmiddel (E 1105 æg), animalsk osteløbe, mælkesyrekultur. Skorpen bør ikke spises. Vakuumpakket. OPBEVARING: Ved højst +8°C. Efter åbning: 15 dage. EMBALLAGE: Sorteres som plast KUNDESERVICE: Coop Danmark A/S, DK-2620 Albertslund, www.coop.dk Fremstillet for Coop a',
  },
  // 12191666 — pesto with Grana Padano. English field is still Danish.
  pesto: {
    en: 'Solsikkeolie, basiljkum 28%, Grana Padano 12,5% (upasteuriseret komælk, salt, osteløbe, konsérveringsmiddel (E 1105 af æg)), ekstra jomfru olivenolie 10%. solsikkekerner, pinjekerner, hvidløgspulver, salt, surhedsregulerende middel (E 330), citronsaftkoncentrat, konserveringsmiddel (E 202).',
    text: 'Solsikkeolie, basiljkum 28%, Grana Padano 12,5% (upasteuriseret komælk, salt, osteløbe, konsérveringsmiddel (E 1105 af æg)), ekstra jomfru olivenolie 10%. solsikkekerner, pinjekerner, hvidløgspulver, salt, surhedsregulerende middel (E 330), citronsaftkoncentrat, konserveringsmiddel (E 202).',
  },
  // 5712873838721 — Basilikum Pesto. Uses both `oste - løbe` and `osteløbe fra lam`.
  basilikum: {
    en: 'i Basilikum pesto Med basilikum og ost. Pasteuriseret. Nettovægt: 190 ge Ingredienser: 33% basilikum, olivenolie, solsikke - olie, 6% Grana Padano BOB ost (mælk, salt, oste - løbe, konserveringsmiddel (E 1105 æggelysozym)), 4% cashewnød - der, kartoffelflager, sukker, 2% Pecorino Romano BOB ost (fåremælk, salt, osteløbe fra lam), salt, 1 % pinje - kerner, surhedsregulerende middel (E 270), hvidløg',
    text: 'i Basilikum pesto Med basilikum og ost. Pasteuriseret. Nettovægt: 190 ge Ingredienser: 33% basilikum, olivenolie, solsikke - olie, 6% Grana Padano BOB ost (mælk, salt, oste - løbe, konserveringsmiddel (E 1105 æggelysozym)), 4% cashewnød - der, kartoffelflager, sukker, 2% Pecorino Romano BOB ost (fåremælk, salt, osteløbe fra lam), salt, 1 % pinje - kerner, surhedsregulerende middel (E 270), hvidløg',
  },
  // 5708229102882 — Peberfrugt Pesto. English field is still Danish.
  peberfrugt: {
    en: 'Rød peber 36%, solsikkeolie, ricotta ost (serumfra pr. 100 pasteuriseret komælk, pasteuriseret komælk, salt, surhedsregulerende middel (mælkesyre)), glukosesirup, løg, dobbelt tomatkoncentrat, salt, Pecorino Romano ost (fåremælk, salt, osteløbe), Grana Padano ost (mælk, salt, osteløbe, konserveringsmiddel Lysozym fra æg)), majsstivelse, ekstra jomfru olivenolie, sukker, surhedsregulerende middel (citronsyre), gærekstrakt, oregano, chili.',
    text: 'Rød peber 36%, solsikkeolie, ricotta ost (serumfra pr. 100 pasteuriseret komælk, pasteuriseret komælk, salt, surhedsregulerende middel (mælkesyre)), glukosesirup, løg, dobbelt tomatkoncentrat, salt, Pecorino Romano ost (fåremælk, salt, osteløbe), Grana Padano ost (mælk, salt, osteløbe, konserveringsmiddel Lysozym fra æg)), majsstivelse, ekstra jomfru olivenolie, sukker, surhedsregulerende middel (citronsyre), gærekstrakt, oregano, chili.',
  },
} as const

const RENNET_DIETS = ['vegan', 'vegetarian', 'plant_based'] as const
const RENNET_OK_DIETS = ['halal', 'kosher'] as const
const ENGLISH_RENNET_OR_MEAT =
  /milk|eggs?\b|chicken|beef|pork|lamb|fish|shellfish|honey|gelatin|gelatine|whey|casein|lactose|cream|butter|cheese|yogurt|yoghurt|lard|tallow|anchov|rennet|isinglass|carmine|e120|cochineal|shellac|e904|l.cysteine|e920|castoreum|\bturkey\b|\bmeat\b/i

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
      barcode: '5715348153886',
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

test('vegan, vegetarian, and plant-based flag Danish osteløbe when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_DANISH_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /osteløbe|oste\s*-\s*løbe/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'salt, osteløbe, mælkesyrekultur'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'OSTELØBE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'animalsk osteløbe'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'oste - løbe'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'osteløbe fra lam'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologisk ostelobe'), 'SAFE')
})

test('microbial and vegetarian Danish osteløbe stay safe for vegetarian', () => {
  const staySafe = [
    // 5000246727377 — cheddar with suffix microbial osteløbe
    'Pasteuriseret mælk, salt, osteløbe microbiel, mælkesyrekultur.',
    // 5712876529923 — grated cheese with prefix microbial osteløbe
    '64% mozzarella (pasteuriseret mælk, salt, starterkultur, mikrobiologisk osteløbe), 34% gouda med chili (pasteuriseret mælk, salt, 0,9% chili, starterkultur, mikrobiologisk ostelobe, farve (E 160b), konserveringsmiddel (E 251)), 2% modificeret kartoffelstivelse.',
    'mikrobiel osteløbe',
    'vegetabilsk osteløbe',
    'vegetarisk osteløbe',
    'uden osteløbe',
    'løbe',
    'envelope',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: 'Pasteuriseret mælk, salt, osteløbe microbiel, mælkesyrekultur.',
    text: 'Pasteuriseret mælk, salt, osteløbe microbiel, mælkesyrekultur.',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, osteløbe, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, osteløbe, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologisk osteløbe'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologisk osteløbe, osteløbe'), 'UNSAFE')
})

test('fit score flags osteløbe for rennet-rejecting diets only', () => {
  for (const names of [
    ['osteløbe', 'mælkesyrekultur', 'salt'],
    ['oste - løbe', 'salt'],
    ['animalsk osteløbe', 'salt'],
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
    ['mikrobiologisk osteløbe', 'salt']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
