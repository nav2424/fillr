import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Hungarian cheese lists animal rennet as `oltóenzim` or `tejoltó`, and Finnish
 * cheese lists it as `juoksute`. The safety haystack is not translated, and
 * English `rennet` does not match. Local dairy words such as `tej`, `sajt`,
 * `maito`, and `juusto` also miss English `milk` / `cheese`, so vegan stays
 * SAFE too. Microbial and vegetarian coagulants stay SAFE for vegetarian.
 * Halal and kosher do not use these tokens.
 */
const OFF_LOCAL_RENNET = {
  // 2869447010304 — Mizo Bácskai gyúrt sajt. English field is empty.
  bacskai: {
    en: '',
    text: '_tej_, étkezési só, tejoltó, kultúra, (_tej_), kalcium-klorid',
  },
  // 5998207901815 — Hajdú Parenyica. English field is empty.
  parenyica: {
    en: '',
    text: 'pasztőrözött _tej_, étkezési só, szilárdító anyag: kalcium-klorid, oltóenzim, kultúra, természetes füst',
  },
  // 5998216703691 — Fino Mini Trappista. English field is empty.
  fino: {
    en: '',
    text: 'pasztőrözött _tehéntej_, konyhasó, szilárdító anyag: kalcium-klorid; tartósítószer : kálium-nitrát; baktérium színtenyészet, oltóenzim',
  },
  // 6410405215550 — Pirkka kermajuusto. English field is empty.
  kermajuusto: {
    en: '',
    text: 'Pastöroitu maito, suola, hapate, juoksute',
  },
  // 7340191158412 — Coop Grana Padano. English field is empty.
  grana: {
    en: '',
    text: 'Pastöroimaton lehmänmaito, suola, eläinperäinen juoksute, säilöntäaine: lysotsyymi kananmunasta.',
  },
  // 6410405132376 — Pirkka mozzarella. English field is empty.
  mozzarella: {
    en: '',
    text: 'Pastöroitu maito (Saksa), suola, happamuudensäätöaine (E330), juoksute',
  },
  // 6410405189912 — Pirkka Edam. English field is empty.
  edam: {
    en: '',
    text: 'Pastöroitu _maito_, suola, hapate, juoksute, happamuudensäätöaine (E509).',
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
      barcode: '6410405215550',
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

test('vegan, vegetarian, and plant-based flag Hungarian and Finnish animal rennet when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_LOCAL_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /tejoltó|oltóenzim|juoksute/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'só, oltóenzim, kultúra'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'TEJOLTÓ'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'hapate, juoksute'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'suola, juoksutetta'), 'UNSAFE')
})

test('microbial and vegetarian Hungarian and Finnish coagulants stay safe for vegetarian', () => {
  const staySafe = [
    // 4335619281226 — Milbona grated trappista with microbial oltóenzim
    'Pasztőrözött tehéntej, étkezési só, sajtkultúrák, mikrobiológiai oltóenzim, csomósodást gátló anyag: burgonya - keményítő**.',
    // 20248802 — Pilos trappista with microbial oltóenzim
    'Tej, étkezési só, mikrobiológiai oltóenzim, tejsavbaktériumok, kalcium-klorid; kálium-nitrát',
    // 20586065 — Lidl camembert with microbial oltóenzim
    'Pasztőrözött tehéntej, étkezési só, tejsavbaktériumok, mikrobiológiai oltóenzim, nemespenész-színtenyészet.',
    // 4056489157984 — Pilos túró with plant oltóenzim
    'Tej, tejsavbaktérium-kultúrák, növényi oltóenzim.',
    // 6430053731929 — Herkkutilan kermajuusto with microbial juoksute
    'Pastöroitu MAITO, suola, hapate, happamuudensäätöaine (E509), mikrobiologinen juoksute',
    // 6406180003154 — Erätuli juustoleipä with microbial juoksute
    'pastöroitu maito, suola (0,5%) mikrobiologinen juoksute',
    // 6430053732506 — Herkkutilan slices with microbial juoksute
    'pastöroitu MAITO, suola, hapate, kalsiumkloridi (E509), mikrobiologinen juoksute.',
    // 8718885890174 — SoFine tofu with kasvisjuoksute
    'Tofu (86%) [_soijapavut_*, vesi, kasvisjuoksute (kalsiumsulfaatti)], marinadi (vesi, suola, mausteet*)',
    'oltóenzim mikrobiológiai',
    'mikrobiális oltóenzim',
    'juoksute mikrobiologinen',
    'kasviperäinen juoksute',
    'mikrobien juoksutetta',
    'oltóenzim nélkül',
    'ilman juoksutetta',
    'oltó kultúra',
    'sajt',
    'juusto',
    'tej',
    'maito',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: 'Pastöroitu MAITO, suola, hapate, happamuudensäätöaine (E509), mikrobiologinen juoksute',
    text: 'Pastöroitu MAITO, suola, hapate, happamuudensäätöaine (E509), mikrobiologinen juoksute',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, oltóenzim, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, juoksute, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologinen juoksute'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiologinen juoksute, juoksute'), 'UNSAFE')
})

test('fit score flags local animal rennet for rennet-rejecting diets only', () => {
  for (const names of [
    ['oltóenzim', 'kultúra', 'só'],
    ['tejoltó', 'só'],
    ['juoksute', 'suola'],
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
    ['mikrobiologinen juoksute', 'suola']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
