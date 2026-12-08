import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * French cheese lists animal rennet as `présure` or `presure`.
 * Confirmed on world.openfoodfacts.org. The safety haystack is not translated,
 * and English `rennet` does not match. Halal and kosher do not use this token.
 * `sans présure` and microbial `enzyme coagulante` stay SAFE.
 */
const OFF_PRESURE = {
  // 3760151620010 — fromage blanc; présure is the only animal word
  fromageBlanc: {
    en: 'présure, ferments lactiques, matière grasse non précisée.',
    text: 'présure, ferments lactiques, matière grasse non précisée.',
  },
  // 3267031651053 — Coulommiers
  coulommiers: {
    en: '',
    text: 'lait cru de vache, sel , présure, ferments.',
  },
  // 3273220012123 — English field is still French and is the field the haystack keeps
  petitBilly: {
    en: '_Lait_ de chèvre pasteurisé (origine : France, lait collecté à moins de 70 km de la fromagerie), sel, ferments lactiques, présure naturelle.',
    text: '_Lait_ de chèvre pasteurisé (origine : France, lait collecté à moins de 70 km de la fromagerie), sel, ferments lactiques',
  },
  // 26065861
  crottins: {
    en: '',
    text: "Lait de chèvre pasteurise', protéines de lait de chèvre', ferments, sel, présure animale. 'origine: France.",
  },
  // 14895180 — unaccented presure
  caillaou: {
    en: '',
    text: 'lait ferments sel presure',
  },
  // 19722629
  fromageBlancBattu: {
    en: '',
    text: 'lait cru de chèvre, ferments lactiques (lait), présure, papier de surface traité au sorbate de potassium. sans sel ajouté.',
  },
  // 2200507038232
  parmigiano: {
    en: '',
    text: 'Lait cru de vache - sel - présure animale.',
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
      barcode: '3760151620010',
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

test('vegan, vegetarian, and plant-based flag French présure when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_PRESURE)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /pr[eé]sure/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'PRÉSURE'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'PRESURE'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'présures'), 'UNSAFE')
})

test('rennet-free French cheese and microbial coagulant stay safe', () => {
  const staySafe = [
    // 3175681132467 — goat cheese declared without animal rennet, plus honey
    "Boulgour d'orge&quot; cuit 39,6%, boulgour de blé complet* réhydraté 35,4%, oignons, fromage de chèvre* 6,1% (sans présure animale), huiles végétales&quot; (huile de tournesol oléique&quot;, huile de tournesol&quot;), farine de blé 5,5%, flocons d'avoine complète&quot;, flocons de blé complet* 4,1%, miel&quot; 2,6%, graines de pavot* 1%, sel de mer, poivre&quot;. *Ingrédients issus de l'agriculture biologique. Peut contenir du céleri, des fruits à coque, du lupin, de la moutarde, du sésame et du soja.",
    'fromage de chèvre (sans présure animale), sel',
    'SANS PRESURE',
    'sans  présure',
    'sans-présure',
    // 3270190207689 — vegetarian Emmental uses enzyme coagulante, not présure
    '_Lait_ de vache pasteurisé (origine France), sel, enzyme coagulante, ferments lactiques (contient _lait_)',
    'enzyme coagulante',
    'pressure',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    for (const preference of [...RENNET_DIETS, ...RENNET_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, présure, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, rennet, cultures'), 'SAFE')
})

test('fit score flags présure for rennet-rejecting diets only', () => {
  const names = ['présure', 'ferments lactiques', 'matière grasse non précisée']
  for (const preference of RENNET_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of RENNET_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      names
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const withoutRennet = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegetarian'], goal: '' },
    ['fromage de chèvre (sans présure animale)', 'sel']
  )
  assert.deepEqual(withoutRennet.goalConflicts, [])
  assert.equal(withoutRennet.preferencePenalty, 0)
})
