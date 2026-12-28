import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Polish cheese lists animal rennet as `podpuszczka`. The safety haystack is
 * not translated, and English `rennet` does not match. Polish dairy words such
 * as `mleko` also miss English `milk`. Microbial coagulants stay SAFE for
 * vegetarian. Halal and kosher do not use these tokens. The cheese-style
 * adjective `podpuszczkowy` stays unmatched.
 */
const OFF_POLISH_RENNET = {
  // 5011069131791 — Cheestrings. English field is still Polish.
  cheestrings: {
    en: 'pl ser twardy półtłusty niedojrzewajacy minimum 40% tłuszczu w suchej masie, masa netto: 168g (8x21g) składniki: pastervzowane mleko krowie (96%), sól, regulatory kwasowości (kwas cytrynowy, kwas mlekowy), podpuszczka, kultury bakterií mlekowych (mleko). nährwertangaben /',
    text: 'pl ser twardy półtłusty niedojrzewajacy minimum 40% tłuszczu w suchej masie, masa netto: 168g (8x21g) składniki: pastervzowane mleko krowie (96%), sól, regulatory kwasowości (kwas cytrynowy, kwas mlekowy), podpuszczka, kultury bakterií mlekowych (mleko). nährwertangaben /',
  },
  // 5602384002158 — Gourmes goat cheese. English field is empty; Polish list is used.
  gourmes: {
    en: '',
    text: '_mleko_ kozie pasteryzowane, stabilizator (chlorek wapnia), podpuszczka, substancja konserwująca (lizozym z białka _jaja_ kurzego), kultury bakterii mlekowych, sól.',
  },
  // 3523230040129 — Soignon goat spread. English field is empty.
  soignon: {
    en: '',
    text: '_Mleko_ kozie pasteryzowane, śmietana z pasteryzowanego _mleko_ koziego, sól, kultury starterowe, podpuszczka.',
  },
  // 5906207050068 — Corregio. English field is empty.
  corregio: {
    en: '',
    text: 'mleko, sól, stabilizator: chlorek wapnia, podpuszczka, bakterie fermentacji mlekowej, substancja konserwująca: lizozym (z białka jaj).',
  },
  // 8021398301588 — Gorgonzola Pikantna. English field is empty; calf rennet.
  gorgonzola: {
    en: '',
    text: '_mleko_ pasteryzowane, sól, bakterie kwasu mlekowego, podpuszczka cielęca, pleśń: Penicillium roqueforti.',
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
      barcode: '5011069131791',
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

test('vegan, vegetarian, and plant-based flag Polish podpuszczka when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_POLISH_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /podpuszczk/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'sól, podpuszczka, kultury'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'PODPUSZCZKA'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'podpuszczka zwierzęca'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'podpuszczka cielęca'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'podpuszczki'), 'UNSAFE')
})

test('microbial and vegetarian Polish podpuszczka stay safe for vegetarian', () => {
  const staySafe = [
    // 5902899141688 — Gouda slices with microbial rennet
    'Mleko pasteryzowane, kultury bakterii, sól, stabilizator: chlorek wapnia, podpuszczka mikrobiologiczna, barwnik: karoteny.',
    'podpuszczka mikrobiologiczna',
    'mikrobiologiczna podpuszczka',
    'podpuszczka roślinna',
    'podpuszczka wegetariańska',
    'bez podpuszczki',
    'ser podpuszczkowy',
    'Cheddar-ser podpuszczkowy, dojrzewający, w plastrach. Składniki: mleko, sól, podpuszczka mikrobiologiczna',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: 'Mleko pasteryzowane, kultury bakterii, sól, stabilizator: chlorek wapnia, podpuszczka mikrobiologiczna, barwnik: karoteny.',
    text: '_Mleko_ pasteryzowane, kultury bakterii, sól, stabilizator: chlorek wapnia, podpuszczka mikrobiologiczna, barwnik: karoteny.',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'sól, podpuszczka, kultury'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'sól, podpuszczka cielęca, kultury'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'podpuszczka mikrobiologiczna'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'podpuszczka mikrobiologiczna, podpuszczka'), 'UNSAFE')
})

test('fit score flags podpuszczka for rennet-rejecting diets only', () => {
  for (const names of [
    ['podpuszczka', 'sól'],
    ['podpuszczka cielęca', 'sól'],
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
    ['podpuszczka mikrobiologiczna', 'sól']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
