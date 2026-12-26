import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * German cheese lists animal rennet as `Lab`; Dutch cheese lists it as
 * `stremsel`. The safety haystack is not translated, and English `rennet`
 * does not match. Microbial and vegetarian coagulants stay SAFE for
 * vegetarian. Halal and kosher do not use these tokens.
 */
const OFF_GERMAN_RENNET = {
  // 3161710000678 — Geramont. English field is still German.
  geramont: {
    en: 'Pasteurisierte Kuhmilch, Rahm, Käsereikulturen, Lab, Speisesalz.',
    text: 'Pasteurisierte Kuhmilch, Rahm, Käsereikulturen, Lab, Speisesalz.',
  },
  // 4104420076921 — Parmigiano. English field empty.
  parmigiano: {
    en: '',
    text: 'MILCH*, Speisesalz, tierisches Lab *aus biologischer Landwirtschaft.',
  },
  // 4047247731218 — Grana Padano. English field empty.
  granaPadano: {
    en: '',
    text: 'Kuhmilch, Speisesalz, tierisches Lab.',
  },
  // 4388844263406 — Tête de Moine. English field empty.
  teteDeMoine: {
    en: '',
    text: 'Käsereimilch, Speisesalz, Säverungskulturen, tierisches Lab.',
  },
} as const

const OFF_DUTCH_RENNET = {
  // 8712243058169 — Beemster. English field empty. Unqualified stremsel.
  beemster: {
    en: '',
    text: 'Koemelk (gepasteuriseerd), zout, zuursel, stremsel, conserveermiddel (E251), natuurlijke kleurstof (annatto).',
  },
  // 8717389303074 — Rotterdamse oude. English field empty.
  rotterdamseOude: {
    en: '',
    text: 'Gepasteuriseerde koemelk, zout, zuursel, dierlijk stremsel, conserveermiddel: E251, kleurstof: E160b(ii)',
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
      barcode: '3161710000678',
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

test('vegan, vegetarian, and plant-based flag German Lab when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_GERMAN_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /\bLab\b/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'Speisesalz, Lab, Kulturen'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'LAB'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'Käselab'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'Labferment'), 'UNSAFE')
})

test('vegan, vegetarian, and plant-based flag Dutch stremsel when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_DUTCH_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /stremsel/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'zout, stremsel, zuursel'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'dierlijk stremsel'), 'UNSAFE')
})

test('microbial and vegetarian Lab or stremsel stay safe for vegetarian', () => {
  const staySafe = [
    // 4104420138827 — Alnatura Gouda with microbial rennet
    'MILCH*, Speisesalz, mikrobielles Lab, Käsereikulturen *aus biologischer Landwirtschaft',
    // 4316268711944 — Crémeux de Normandie with microbial rennet
    'Pasteurisierte Kuhmilch, Speisesalz, Käsereikulturen (enthält Milch), mikrobielles Lab',
    // 8718907426077 — AH mozzarella with vegetarian rennet
    'Melk, zout, vegetarisch stremsel, voedingszuur (citroenzuur [E330]).',
    // 5711953115868 — Apetina with microbial stremsel
    'MELK, zout, zuursel, microbieel stremsel',
    'mikrobielles Lab',
    'vegetarisches Lab',
    'pflanzliches Lab',
    'ohne Lab',
    'vegetarisch stremsel',
    'microbieel stremsel',
    'plantaardig stremsel',
    'zonder stremsel',
    'Laboranalyse',
    'Label',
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
    text: 'MILCH*, Speisesalz, mikrobielles Lab, Käsereikulturen',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, Lab, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, stremsel, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobielles Lab'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobielles Lab, Lab'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'vegetarisch stremsel, stremsel'), 'UNSAFE')
})

test('fit score flags Lab and stremsel for rennet-rejecting diets only', () => {
  for (const names of [
    ['Lab', 'Käsereikulturen', 'Speisesalz'],
    ['stremsel', 'zuursel', 'zout'],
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
    ['mikrobielles Lab', 'Speisesalz']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)

  const vegetarianStremsel = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['vegetarisch stremsel', 'zout']
  )
  assert.deepEqual(vegetarianStremsel.goalConflicts, [])
  assert.equal(vegetarianStremsel.preferencePenalty, 0)
})
