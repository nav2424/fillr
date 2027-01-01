import test from 'node:test'
import assert from 'node:assert/strict'

import { personalizeScanResult } from './personalizationEngine'
import { buildProfileMatches } from './buildProfileMatches'
import { extractEnglishIngredientHaystackForSafety } from './ingredientTextParsing'
import type { ScanResult } from '../types'

/**
 * Czech cheese lists animal rennet as `syřidlo`, Slovak as `syridlo`, and
 * Romanian as `cheag`. The safety haystack is not translated, and English
 * `rennet` does not match. Local dairy words such as `mléko`, `mlieko`, and
 * `lapte` also miss English `milk`, so vegan stays SAFE too. Microbial
 * coagulants stay SAFE for vegetarian. Halal and kosher do not use these tokens.
 */
const OFF_LOCAL_RENNET = {
  // 8590421038567 — Czech Gouda. English field is still Czech.
  gouda: {
    en: 'mléko, jedlá sůl, sýrařské kultury, syřidlo.',
    text: 'mléko, jedlá sůl, sýrařské kultury, syřidlo.',
  },
  // 8595250104278 — Korbáčik uzený.
  korbacik: {
    en: 'sýr (pasterované mléko, syřidlo, sýrařské kultury), jedlá sůl s jódem (jedlá sůl, jodičnan draselný)',
    text: 'sýr (pasterované mléko, syřidlo, sýrařské kultury), jedlá sůl s jódem (jedlá sůl, jodičnan draselný)',
  },
  // 4337256863735 — gnocchi with pecorino syřidlo.
  gnocchi: {
    en: 'Cz Gnocchi-bramborové noky ochucené bazalkovým pestem. Složení: bramborové pyré 70 % (pitná voda, bramborové vločky 22,9%), pšeničná mouka, bramborový škrob, bazalkové pesto 3% (bazalka 52%, slunečnicový olej, sýr pecorino (ovčí mléko, jedlá sůl, syřidlo), sušená syrovátka, jedlá sůl, bramborové vločky (brambory, aromata, emulgátor (mono-a diglyceridy mastných kyselin), stabilizátor (difosforečnany), antioxidanty (disiřičitan sodný, estery mastných kyselin s kyselinou askorbovou), kyselina (kyselina citronová)',
    text: 'Cz Gnocchi-bramborové noky ochucené bazalkovým pestem. Složení: bramborové pyré 70 % (pitná voda, bramborové vločky 22,9%), pšeničná mouka, bramborový škrob, bazalkové pesto 3% (bazalka 52%, slunečnicový olej, sýr pecorino (ovčí mléko, jedlá sůl, syřidlo), sušená syrovátka, jedlá sůl, bramborové vločky (brambory, aromata, emulgátor (mono-a diglyceridy mastných kyselin), stabilizátor (difosforečnany), antioxidanty (disiřičitan sodný, estery mastných kyselin s kyselinou askorbovou), kyselina (kyselina citronová)',
  },
  // 8594019171261 — Slovak Balkánsky syr. English field is still Slovak.
  balkansky: {
    en: 'Balkánsky syr, 200g Zloženie: mlieko, Jedlá soľ, mliečne kultúry, syridlo. Spotrebujte do: vid. vrchnú stranu obalu. Skladujte pri teplote +2 °C až +8 °C. Vyrobené v Českej republike. Distributor: LABAS s.r.o., Textilná 1, 040 12, Slovenská republika Výživové údaje: Energia Tuky z toho nasýtené mastné Sacharidy z toho cukry Bielkoviny Soľ 9 8 524019 171261&quot; & - way ES',
    text: 'Balkánsky syr, 200g Zloženie: mlieko, Jedlá soľ, mliečne kultúry, syridlo. Spotrebujte do: vid. vrchnú stranu obalu. Skladujte pri teplote +2 °C až +8 °C. Vyrobené v Českej republike. Distributor: LABAS s.r.o., Textilná 1, 040 12, Slovenská republika Výživové údaje: Energia Tuky z toho nasýtené mastné Sacharidy z toho cukry Bielkoviny Soľ 9 8 524019 171261&quot; & - way ES',
  },
  // 5941707001301 — Romanian cow cheese.
  branaza: {
    en: 'Lapte de vaca, culturi lactice, cheag',
    text: 'Lapte de vaca, culturi lactice, cheag',
  },
  // 5941360015776 — Cascaval DeSenvis.
  cascaval: {
    en: 'lapte de vacă pasteurizat, sare, culturi lactice, cheag',
    text: 'lapte de vacă pasteurizat, sare, culturi lactice, cheag',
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
      barcode: '8590421038567',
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

test('vegan, vegetarian, and plant-based flag Czech, Slovak, and Romanian animal rennet when the list never says rennet', () => {
  for (const [name, label] of Object.entries(OFF_LOCAL_RENNET)) {
    const text = haystack(label)
    assert.ok(text.length > 0, name)
    assert.match(text, /syřidlo|syridlo|cheag/i, name)
    assert.doesNotMatch(text, /rennet/i, name)
    assert.doesNotMatch(text, ENGLISH_RENNET_OR_MEAT, name)
    for (const preference of RENNET_DIETS) {
      assert.equal(statusFor([preference], text), 'UNSAFE', `${preference} ${name}`)
    }
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${name}`)
    }
  }
  assert.equal(statusFor(['vegetarian'], 'sůl, syřidlo, kultury'), 'UNSAFE')
  assert.equal(statusFor(['vegan'], 'SYŘIDLO'), 'UNSAFE')
  assert.equal(statusFor(['plant_based'], 'mliečne kultúry, syridlo'), 'UNSAFE')
  assert.equal(statusFor(['vegetarian'], 'culturi lactice, cheag'), 'UNSAFE')
})

test('microbial and vegetarian Czech, Slovak, and Romanian coagulants stay safe for vegetarian', () => {
  const staySafe = [
    // 5902431278483 — Irish cheddar with Czech microbial syřidlo
    'Obsah tuku v sušině: nejméně 48 %. Obsah sušiny: nejméně 61 %. Složení: Cheddar White sýr (pasterizované MLÉKO, jedlá sůl, mlékárenské kultury, mikrobiální syřidlo), Cheddar Red sýr (pasterizované MLEKO, jedlá sůl, mlékárenské kultury, mikrobiální syřidlo, barvivo: karoteny), škrob.',
    // 8590421064047 — blue cheese with Czech microbial syřidlo
    'mléko*, jedlá sůl, mikrobiální syřidlo, mlékárenská kultura, ušlechtilá plíseň Penicillium roqueforti. *z ekologického zemědělství.',
    // 20800895 — Slovak Gouda with microbial syridlo and Romanian cheag microbian
    'SK Gouda-syr, blok. Zloženie: pasterizované mlieko, jedlá soľ, syrárske kultúry, mikrobiálne syridlo. RO Ingrediente: lapte pasteurizat, sare, culturi lactice selecționate, cheag microbian.',
    // 2501990003920 — Romanian microbial cheag
    'lapte de vacă pasteurizat, cheag microbian.',
    'syřidlo mikrobiální',
    'syridlo mikrobiálne',
    'vegetariánské syřidlo',
    'rostlinné syřidlo',
    'cheag vegetal',
    'bez syřidla',
    'fără cheag',
    'încheagă',
    'sýr',
    'syr',
  ]
  for (const raw of staySafe) {
    const text = haystack({ en: '', text: raw })
    assert.equal(statusFor(['vegetarian'], text), 'SAFE', raw)
    for (const preference of RENNET_OK_DIETS) {
      assert.equal(statusFor([preference], text), 'SAFE', `${preference} ${raw}`)
    }
  }

  const microbial = haystack({
    en: 'mléko, jedlá sůl, mikrobiální syřidlo, mlékárenská kultura.',
    text: 'mléko, jedlá sůl, mikrobiální syřidlo, mlékárenská kultura.',
  })
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], microbial), 'SAFE', preference)
  }
})

test('English rennet still flags diets that reject animal rennet', () => {
  for (const preference of RENNET_DIETS) {
    assert.equal(statusFor([preference], 'salt, rennet, cultures'), 'UNSAFE', preference)
  }
  assert.equal(statusFor(['halal'], 'salt, syřidlo, cultures'), 'SAFE')
  assert.equal(statusFor(['kosher'], 'salt, cheag, cultures'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiální syřidlo'), 'SAFE')
  assert.equal(statusFor(['vegetarian'], 'mikrobiální syřidlo, syřidlo'), 'UNSAFE')
})

test('fit score flags local animal rennet for rennet-rejecting diets only', () => {
  for (const names of [
    ['syřidlo', 'sýrařské kultury', 'sůl'],
    ['syridlo', 'soľ'],
    ['cheag', 'sare'],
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
    ['mikrobiální syřidlo', 'sůl']
  )
  assert.deepEqual(microbial.goalConflicts, [])
  assert.equal(microbial.preferencePenalty, 0)
})
