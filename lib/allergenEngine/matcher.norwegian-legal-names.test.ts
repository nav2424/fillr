/**
 * Whole-word matching misses Norwegian legal allergen names that do not contain
 * the English or French dictionary words (milk/lait, wheat/blé, peanut/arachide).
 *
 * OCR never translates Norwegian labels. Barcode scans prefer ingredients_text_en,
 * and on these retail products that field is still Norwegian. Empty OFF allergen
 * tags leave text matching as the only safety path.
 *
 * Distinct from Danish (mælk/hvede), Swedish (mjölk/vete), and Dutch (melk/tarwe).
 *
 * Run: npx tsx --test lib/allergenEngine/matcher.norwegian-legal-names.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { detectAllergensEvidenceBased, buildUserAllergenConfig } from './index'
import { getCeliacSeverity, runCeliacCheck } from './matcher'
import { parseSections } from './textParser'

function detect(allergies: string[], ingredients_text: string) {
  return detectAllergensEvidenceBased(
    { ingredients_text },
    buildUserAllergenConfig(allergies)
  )
}

test('melk is CONTAINS for milk allergy (Norwegian milk ≠ English milk)', () => {
  const out = detect(['milk'], 'sukker, melk, kakao')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('OFF 5711953002311 Starbucks melk haystack is CONTAINS for milk allergy', () => {
  const out = detect(
    ['milk'],
    'Melk, starbuckskaffe (vann og kaffeekstrakter), sukker, naturlig smakstilsetning, surhetsregulerende middel (kaliumkarbonat), stabilisatorer (karrageenan, guar gum), emulgatorer (mono - og di-glycerider av fettsyrer av vegatabilsk opprinnelse).'
  )
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('OFF 7048840205516 yoghurt Melk haystack is CONTAINS for milk allergy', () => {
  const out = detect(
    ['milk'],
    'Melk (3 % fett), 3,4 % melonjuice*, 3% sukker, melkeproteiner, druejuicekonsentrat,oligofruktose, modifisert maisstivelse, pasjonsfruktjuice*, frukt - og grønnsakskonsentrat, pektin, naturlig aroma, laktase, yoghurtkultur. *fra konsentrat'
  )
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('OFF 7613036305648 cappuccino melk haystack is CONTAINS for milk allergy', () => {
  const out = detect(['milk'], 'Brent og malt kaffe, helmelkpulver (81,9%), sukker, smørolje (melk)')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('skummetmelk is CONTAINS for milk allergy (compound, no word milk)', () => {
  const out = detect(['milk'], 'sukker, skummetmelk, salt')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('eggehvite is CONTAINS for egg allergy (Norwegian egg white ≠ egg)', () => {
  const out = detect(
    ['eggs'],
    'Sukker, glukosesirup, sukret kondensert skummetmelk, kakaosmør, sheaolje, kakaomasse, skummetmelkpulver, stabilisator  (sorbitol), mysepulver (melk), melkefett, invertsukkersirup, fettredusert kakaopulver, maltekstrakt fra bygg, eggehvite, emulgator (soyalecitin, solsikkelecitin), aroma.'
  )
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'eggs'))
})

test('OFF 7044410110310 hvetemel is CONTAINS for wheat allergy', () => {
  const out = detect(
    ['wheat'],
    'Hvetemel, melbehandlingsmiddel (askorbinsyre). Inneholder 80% av kornets bestanddeler.'
  )
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'wheat'))
})

test('OFF 7035620035678 peanøtter is CONTAINS for peanut allergy', () => {
  const out = detect(['peanuts'], 'Røstede peanøtter 97 %, rapsolje, kokosolje og salt.')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'peanuts'))
})

test('tree nuts stay SAFE on peanut-only peanøtter', () => {
  const out = detect(['tree_nuts'], 'Røstede peanøtter 97 %, rapsolje, kokosolje og salt.')
  assert.equal(out.overall_status, 'SAFE')
  assert.equal(out.matched_allergens.some((m) => m.allergen_id === 'tree_nuts'), false)
})

test('OFF 7035620046162 regnbueørret is CONTAINS for fish allergy', () => {
  const out = detect(['fish'], 'Regnbueørret (oncorhynchus mykiss), salt.')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'fish'))
})

test('OFF 7340011409595 reker is CONTAINS for shellfish allergy', () => {
  const out = detect(
    ['shellfish'],
    'Vann, reker 48%, salt, surhetsregulerende midler (E 330, E 262), konserveringsmidler (E 211, E 202), stabilisatorer (E 410, E 415)'
  )
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'shellfish'))
})

test('kokosmelk does not fire milk (compound, do not add coconut-milk anti-match)', () => {
  const out = detect(['milk'], 'vann, kokosmelk, salt')
  assert.equal(out.overall_status, 'SAFE')
  assert.equal(out.matched_allergens.some((m) => m.allergen_id === 'milk'), false)
})

test('kakaosmør does not fire milk (compound cocoa butter)', () => {
  const out = detect(['milk'], 'sukker, kakaosmør, salt')
  assert.equal(out.overall_status, 'SAFE')
  assert.equal(out.matched_allergens.some((m) => m.allergen_id === 'milk'), false)
})

test('Inneholder: melk is CONTAINS for milk allergy', () => {
  const out = detect(['milk'], 'maisstivelse, sukker, salt. Inneholder: melk')
  assert.equal(out.overall_status, 'CONTAINS')
  assert.ok(out.matched_allergens.some((m) => m.allergen_id === 'milk'))
})

test('parseSections treats Inneholder: as Contains and does not steal Inneholder 80%', () => {
  const parsed = parseSections('maisstivelse, salt. Inneholder: melk, hvete')
  assert.match(parsed.contains_text, /melk/i)
  assert.match(parsed.contains_text, /hvete/i)
  assert.doesNotMatch(parsed.ingredients_text, /Inneholder:/i)

  const flour = parseSections(
    'Hvetemel, melbehandlingsmiddel (askorbinsyre). Inneholder 80% av kornets bestanddeler.'
  )
  assert.equal(flour.contains_text, '')
  assert.match(flour.ingredients_text, /Inneholder 80%/i)

  const may = parseSections('mais, salt. Kan inneholde: nøtter')
  assert.match(may.may_contain_text, /nøtter/i)
  assert.doesNotMatch(may.contains_text, /nøtter/i)

  const nuts = detect(['tree_nuts'], 'mais, salt. Kan inneholde: nøtter')
  assert.equal(nuts.overall_status, 'MAY_CONTAIN')
})

test('celiac AVOID on hvetemel and mel av hvete, but not boghvete', () => {
  assert.equal(getCeliacSeverity(runCeliacCheck(['hvetemel', 'salt'], '')), 'AVOID')
  assert.equal(
    getCeliacSeverity(runCeliacCheck(['Siktet mel av Hvete', 'salt'], '')),
    'AVOID'
  )
  assert.equal(
    getCeliacSeverity(runCeliacCheck(['sukker', 'kakao'], 'Inneholder: gluten')),
    'AVOID'
  )
  assert.equal(getCeliacSeverity(runCeliacCheck(['boghvete', 'salt'], '')), 'SAFE')
})

test('short Norwegian terms do not fire on English lookalikes', () => {
  const milk = detect(['milk'], 'water, host, most, cost, frost, poster, boston')
  assert.equal(milk.overall_status, 'SAFE')
  const fish = detect(['fish'], 'water, fiscal, starfish, office, fortune, tuning')
  assert.equal(fish.overall_status, 'SAFE')
  const wheat = detect(['wheat'], 'water, ragu, popcorn, corn flakes')
  assert.equal(wheat.overall_status, 'SAFE')
})
