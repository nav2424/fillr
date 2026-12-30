import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Norwegian cheese lists animal rennet as `løpe`, `løype`, `osteløpe`,
 * `kalveløpe`, or `kalveløype`. The safety haystack is not translated, and
 * English `rennet` does not match. Norwegian dairy words such as `melk` also
 * miss English `milk`. Microbial coagulants stay SAFE for vegetarian. Halal
 * and kosher do not use these tokens.
 */
const OFF_NORWEGIAN_RENNET = {
  // 7035451100019 — Eggen Fjellblå. English field is still Norwegian.
  fjellbla: {
    en: 'Melk, Løpe, Salt, Blåmuggkultur',
    text: 'Melk, Løpe, Salt, Blåmuggkultur',
  },
  // 80390800 — Parmigiano Reggiano. English field is still Norwegian.
  parmigiano: {
    en: 'Upasteurisert kumelk, salt, animalsk løpe.',
    text: 'LAIT, sel, présure, Min,32%dematieregrasse',
  },
  // 3176582009964 — Le Rustique Brie. English field is still Norwegian.
  brie: {
    en: 'Pasteurisert kumelk, syrekultur, salt og løpe',
    text: 'Lait pasteurisé origine France',
  },
  // 3292797041510 — Vacherin Mont D'or. English field is still Norwegian.
  vacherin: {
    en: 'Upasteurisert kumelk, salt, animalsk løpe, syrekultur.',
    text: 'Upasteurisert kumelk, salt, animalsk løpe, syrekultur.',
  },
  // 7090026030016 — Bæråscammen. English field is still Norwegian.
  baerosen: {
    en: 'Pasteurisert kumelk, salt, animalsk kalveløpe, syrekultur, hvitmugg.',
    text: 'Pasteurisert kumelk, salt, animalsk kalveløpe, syrekultur, hvitmugg.',
  },
  // 7035620029622 — Camembert Eldorado. English field is still Norwegian.
  camembert: {
    en: 'Pasteurisert kumelk, melkesyrekultur, animalsk osteløpe, salt.',
    text: 'Pasteurisert kumelk, melkesyrekultur, animalsk osteløpe, salt.',
  },
  // 8004603100848 — Mozzarella. English field is still Norwegian and uses løype.
  mozzarella: {
    en: 'Pasturisert ku melk, salt, løype, fermenteringsstarter',
    text: 'Pasturisert ku melk, salt, løype, fermenteringsstarter',
  },
  // 7032069721377 — Fyldig gouda. English field is still Norwegian and uses løype.
  gouda: {
    en: 'Pasteurisert melk (99 %), salt, løype, konserveringsmiddel (E 251), surhetsregulerende middel (E 509), melkesyrekultur (inneholder melk), fargestoff (E 160a).',
    text: 'Pasteurisert melk (99 %), salt, løype, konserveringsmiddel (E 251), surhetsregulerende middel (E 509), melkesyrekultur (inneholder melk), fargestoff (E 160a).',
  },
  // 7090052420126 — Ystepikene Bedaost. English field is still Norwegian.
  bedaost: {
    en: 'Pasteurisert kumelk, rapsolje, salt, bestrålt krydder,  kalveløype, syrekultur',
    text: 'Pasteurisert kumelk, rapsolje, salt, bestrålt krydder,  kalveløype, syrekultur',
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
      barcode: '7035451100019',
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

test('vegan, vegetarian, and plant-based flag Norwegian løpe when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_NORWEGIAN_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /løpe|løype/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'salt, løpe, syrekultur'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'LØPE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'animalsk osteløpe'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'kalveløpe'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'løype'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'kalveløype'), 'UNSAFE')
})

test('microbial and vegetarian Norwegian løpe stay safe for vegetarian', () => {
  const staySafe = [
    // 2002148600003 — Norvegia with microbial løpe
    'pasteurisert melk, syrekultur, salt, mikrobiell løpe',
    // 7038010023828 — Tine Haukeli Chevre with microbial løype
    'pasteurisert geitemjølk, syrekultur, salt, mikrobiell løype og muggkultur',
    // 7035620087400 — grated cheese with vegetable løpe
    'Pasteurisert melk, salt, melkesyrekultur, vegetabilsk løpe, surhetsregulerende middel e509, konserveringsmiddel e251.',
    // 7034280000149 — Synnøve with vegetarian løpe
    'Pasteurisert melk, salt, vegetarisk løpe, konserveringsmiddel (E251), melkesyrekultur',
    // 5740200017013 — Castello with suffix microbial osteløpe
    'MELK, FLØTE,  SALT, MELKESYRE-KULTUR, OSTELØPE mikrobiell,  HVITMUGGKULTUR.',
    // 5760466820356 — osteløpe(mikrobiell)
    'Pasteurisert   melk, salt,  melkesyrekultur, osteløpe(mikrobiell).',
    // 7038010054488 — løpe (mikrobiell)
    'Skummet melk, fløte, melkesyrekultur, salt, konserveringsmiddel (kaliumsorbat), løpe (mikrobiell)',
    'mikrobiologisk løpe',
    'uten løpe',
    'slope',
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
    en: 'pasteurisert melk, syrekultur, salt, mikrobiell løpe',
    text: 'pasteurisert melk, syrekultur, salt, mikrobiell løpe',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, løpe, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, osteløpe, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiell løpe'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiell løpe, løpe'), 'UNSAFE')
})

test('fit score flags løpe and løype for rennet-rejecting diets only', () => {
  for (const names of [
    ['løpe', 'syrekultur', 'salt'],
    ['løype', 'salt'],
    ['osteløpe', 'salt'],
    ['kalveløpe', 'salt'],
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
    ['mikrobiell løpe', 'salt']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
