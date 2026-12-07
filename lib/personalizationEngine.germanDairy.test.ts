import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * German labels whose safety haystack never says milk, yogurt, cheese, cream, egg, or whey.
 * Confirmed on world.openfoodfacts.org. Vegetarian, halal, and kosher still allow dairy and eggs.
 * Plant milks, lactic acid, and flavor-only words stay SAFE.
 */
const OFF_GERMAN_DAIRY = {
  // 4306188039938 — whole milk, English field is the German word
  vollmilch: { en: 'Vollmilch', text: 'Vollmilch' },
  // 4056489320562
  weidevollmilch: { en: 'Vollmilch', text: 'Vollmilch' },
  // 4099936000150
  landmilch: { en: 'Vollmilch', text: 'Vollmilch' },
  // 9004584001669
  bioVollmilch: { en: 'Bio Vollmilch', text: 'Bio Vollmilch' },
  // 4061458072762 — lactase enzyme is not the dairy hit
  lactoseFreeMilk: { en: 'vollmilch, laktase.', text: 'Vollmilch, Laktase.' },
  // 4061459751024
  magerJoghurt: { en: 'Magermilch, Milchsäurebakterien', text: 'Magermilch, Milchsäurebakterien' },
  // 4337256379458
  skyr: { en: 'Magermilch, Milchsäurekulturen', text: 'Magermilch, Milchsäurekulturen' },
  // 4061458012171
  quarkMilk: {
    en: 'Magermilch, Milchsäurekulturen, mikrobieller Labaustauschstoff',
    text: 'Magermilch, Milchsäurekulturen, mikrobieller Labaustauschstoff',
  },
  // 4008452011007 — yogurt with no Milch word
  joghurtNatur: { en: 'Joghurt, 3,5% Fett', text: 'Joghurt, 3,5% Fett' },
  // 4316268700313
  joghurtPur: { en: 'Bio Joghurt 3,8% Fett', text: 'Bio Joghurt 3,8% Fett' },
  // 4056489628903
  joghurtMild: { en: 'Joghurt mild, Laktase', text: 'Joghurt mild, Laktase' },
  // 4337185455711
  speisequark: { en: 'Speisequark', text: 'Speisequark' },
  // 4046700236437
  bioQuark: { en: 'Speisequark Magerstufe', text: 'Speisequark Magerstufe' },
  // 4316268545877
  quarkDot: { en: 'Speisequark.', text: 'Speisequark.' },
  // 4104420135123 — OFF underscore emphasis on the raw list
  quarkUnderscore: { en: 'speisequark', text: '_Speisequark_' },
  // 4056489321323
  schlagsahne: { en: 'Schlagsahne, carrageen', text: 'Schlagsahne , carrageen' },
  // 4045317051372
  frischeSahne: { en: 'schlagsahne, stabilisator carrageen.', text: 'schlagsahne, stabilisator carrageen.' },
  // 4388840216482
  schlagsahneStab: { en: 'Schlagsahne, Stabilisator Carrageen.', text: '_Schlagsahne_, Stabilisator Carrageen.' },
  // 4305720014730
  saureSahne: { en: 'Saure Sahne, 10% Fett', text: 'Saure Sahne, 10% Fett' },
  // 4027300003681 — coffee cream, no Milch word
  kaffeesahne: { en: '7,3ml KaffeeSahne 10% Fett Ultrahocherhitzt/UHT', text: '7,3ml KaffeeSahne 10% Fett Ultrahocherhitzt/UHT' },
  // 4002971380804
  frischkaese: { en: 'Frischkäse, Magerstufe', text: 'Frischkäse, Magerstufe' },
  // 40097176
  huettenkaese: { en: 'FRISCHKÄSE, Speisesalz.', text: 'FRISCHKÄSE, Speisesalz.' },
  // 4002971296709
  skyrCheese: { en: 'Frischkäse. Magerstufe.', text: 'Frischkäse. Magerstufe.' },
  // 4250177901525
  hirtenkaese: { en: 'Käse in Salzlake', text: 'Käse in Salzlake' },
  // 4056489037613
  eier: { en: 'Eier.', text: 'Eier.' },
  // 20179496
  eierPlain: { en: 'Eier', text: 'Eier' },
  // 4104420204003
  bruderhahn: { en: 'Eier', text: 'Eier' },
  // 9010158010210
  eierAt: { en: 'Eier', text: 'Eier' },
  // 4063367529740 — mayonnaise, yolk is the only egg word
  mayo: {
    en: 'rapsöl, eigelb, branntweinessig, zucker, speisesalz, senfsaaten, säuerungsmittel: citronensäure, gewürze, antioxidationsmittel: calcium-dinatrium-edta, hefe',
    text: 'Rapsöl (80 %), Eigelb (6 %), Branntweinessig, Zucker, Speisesalz, Senfsaaten, Säuerungsmittel: Citronensäure, Gewürze, Antioxidationsmittel: Calcium-Dinatrium-EDTA',
  },
  // 4061459039801
  dressing: {
    en: 'Wasser, Rapsöl, 0% Zwiebeln, Zucker, Branntweinessig*, Eigelb, modinzierte Stärke, Speisesalz, Säureregulator: Natriumacetate; Verdickungsmittel: Xanthan, Guarkernmehl; Weisser Pfeffer.',
    text: 'Wasser, Rapsöl, 0% Zwiebeln, Zucker, Branntweinessig*, Eigelb, modinzierte Stärke, Speisesalz, Säureregulator: Natriumacetate; Verdickungsmittel: Xanthan, Guarkernmehl; Weisser Pfeffer.',
  },
  // 9066000621301 — fermented sweet whey, coconut water is not milk
  lattella: {
    en: 'fermentierte Süßmolke, 5% Kokosnusswasser, 5% Ananassaft aus Ananassaftkonzentrat, Zucker, Glukose - Fruktose-Sirup, Säuerungsmittel Citronensäure, Antioxidationsmittel Ascorbin - säure, Aroma.',
    text: 'fermentierte Süßmolke, 5% Kokosnusswasser, 5% Ananassaft aus Ananassaftkonzentrat, Zucker, Glukose - Fruktose-Sirup, Säuerungsmittel Citronensäure, Antioxidationsmittel Ascorbin - säure, Aroma.',
  },
} as const

const PLANT_DIETS = ['vegan', 'plant_based'] as const
const DAIRY_OK_DIETS = ['vegetarian', 'halal', 'kosher'] as const
const ALREADY_COVERED =
  /milk|eggs?\b|meat|chicken|beef|pork|lamb|fish|shellfish|honey|gelatin|gelatine|whey|casein|lactose|cream|butter|cheese|yogurt|yoghurt|lard|tallow|anchov|rennet|isinglass|carmine|e120|cochineal|shellac|e904|l.cysteine|e920|castoreum/i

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
      barcode: '4306188039938',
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

test('vegan and plant-based flag German dairy and egg labels that never use the English word', () => {
  for (const [name, label] of Object.entries(OFF_GERMAN_DAIRY)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.doesNotMatch(text, ALREADY_COVERED, name)
    for (const preference of PLANT_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of DAIRY_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegan'], 'KÄSE'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'EIER'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], '_Eier_'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Magermilchpulver'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'Milchzucker'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'Molkenpulver'), 'UNSAFE')
})

test('plant milks, lactic acid, and flavor-only German words stay safe', () => {
  const staySafe = [
    // 8711741355916
    'Kokosmilch (Kokosnussextrakt*, Wasser), Stabilisator:Guargom* (E412).',
    // 4013182020885
    'Wasser, Kidneybohnen* 21 %, Dattelsirup*, Kokosmilch* (Kokosnussextrakt*, Wasser), Sonnenblumenöl*, Haselnuss* 4,5%',
    // 4337256205580
    'Oliven, Wasser, Speisesalz, Milchsäure.',
    'OLIVEN, WASSER, MILCHSÄURE',
    // 4066447862577
    'Weizenmehl, Wasser, Salz, Milchsäure',
    // 4316268618168
    '50% grüne Oliven entsteint, Wasser, Speisesalz, Säureregulator: Milchsäure; Antioxidationsmittel: Ascorbinsäure.',
    'Weißkohl, Salz, Milchsäurebakterien',
    'Hafermilch',
    'Sojamilch',
    'Mandelmilch',
    'Hafer-Milch',
    'Soja-Milch',
    'Haselnussmilch',
    'Erbsenmilch',
    'pflanzliche Milch',
    'Sojajoghurt',
    'Hafer-Joghurt',
    'Joghurtgeschmack',
    'Joghurtaroma',
    'Joghurtalternative',
    'Sojaquark',
    'Quarkgeschmack',
    'Maniokstärke, Käsearoma, Pflanzenöl',
    'Maisgrieß, Käsegeschmack',
    'Käsealternative',
    // 42260905 — cream-stabilizer slogan, not cream
    'Backfee SAHNE FEST HÄLT SAHNE LANGER STEIF Serviervorschlag',
    'enzyme laktase',
    'milchfrei Haferdrink',
    'Milchalternative auf Haferbasis',
    'Milchersatz',
    'zweierlei Gewürze',
    'Weizeneiweiß',
  ]
  for (const text of staySafe) {
    for (const preference of [...PLANT_DIETS, ...DAIRY_OK_DIETS]) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${text}`)
    }
  }
})

test('English dairy and egg words still flag plant diets', () => {
  for (const text of ['milk', 'eggs', 'yogurt', 'cheese', 'cream', 'butter', 'whey', 'honey']) {
    assert.equal(statusFor(['vegan'], text), 'UNSAFE', text)
    assert.equal(statusFor(['plant_based'], text), 'UNSAFE', text)
  }
  assert.equal(statusFor(['vegetarian'], 'milk'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'eggs'), 'SAFE')
  assert.equal(statusFor(['halal'], 'Vollmilch'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'Eier'), 'SAFE')
})

test('fit score flags German dairy for plant diets and ignores it for dairy-ok diets', () => {
  const milk = ['Vollmilch']
  for (const preference of PLANT_DIETS) {
    const hit = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      milk
    )
    assert.equal(hit.goalConflicts.length > 0, true, preference)
    assert.ok(hit.preferencePenalty >= 20, preference)
  }
  for (const preference of DAIRY_OK_DIETS) {
    const miss = buildProfileMatches(
      { allergies: [], sensitivities: [], avoiding: [], preferences: [preference], goal: '' },
      ['Joghurt, 3,5% Fett', 'Eier', 'Eigelb', 'Süßmolke']
    )
    assert.deepEqual(miss.goalConflicts, [], preference)
    assert.equal(miss.preferencePenalty, 0, preference)
  }

  const coconut = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Kokosmilch (Kokosnussextrakt, Wasser)']
  )
  assert.deepEqual(coconut.goalConflicts, [])
  assert.equal(coconut.preferencePenalty, 0)

  const olives = buildProfileMatches(
    { allergies: [], sensitivities: [], avoiding: [], preferences: ['vegan'], goal: '' },
    ['Oliven', 'Wasser', 'Speisesalz', 'Milchsäure']
  )
  assert.deepEqual(olives.goalConflicts, [])
})
