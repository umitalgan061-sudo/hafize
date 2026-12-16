package ai.hafize.mobile

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

class PersonalKeywordTest {
    /** A made-up "word": a sequence of two-tone vowels, each [frames] 20 ms frames long. */
    private data class Part(val f1: Double, val f2: Double, val frames: Int)

    private val heyHafize = listOf(Part(700.0, 1800.0, 8), Part(400.0, 2300.0, 6), Part(750.0, 1250.0, 10), Part(300.0, 2400.0, 7), Part(500.0, 1500.0, 9))
    private val otherWord = listOf(Part(300.0, 900.0, 9), Part(650.0, 1100.0, 9), Part(350.0, 2600.0, 9), Part(600.0, 1000.0, 9))

    /** One spoken take: timing, pitch and loudness vary a little, plus background noise. */
    private fun take(word: List<Part>, seed: Int, stretch: Double = 1.0, noise: Double = 0.002): List<ShortArray> {
        val random = Random(seed)
        val pitch = 1.0 + (random.nextDouble() - 0.5) * 0.06
        val loud = 0.25 + random.nextDouble() * 0.1
        val samples = ArrayList<Double>()
        for (part in word) {
            val count = ((part.frames * stretch * (0.9 + random.nextDouble() * 0.2)) * 320).toInt()
            repeat(count) { i ->
                val t = i / 16000.0
                samples += loud * (0.6 * sin(2 * PI * part.f1 * pitch * t) + 0.4 * sin(2 * PI * part.f2 * pitch * t)) +
                    (random.nextDouble() - 0.5) * noise
            }
        }
        return samples.chunked(320).filter { it.size == 320 }.map { chunk ->
            ShortArray(320) { (chunk[it].coerceIn(-1.0, 1.0) * 32767).toInt().toShort() }
        }
    }

    private fun silence(frames: Int, seed: Int = 99): List<ShortArray> {
        val random = Random(seed)
        return List(frames) { ShortArray(320) { ((random.nextDouble() - 0.5) * 0.002 * 32767).toInt().toShort() } }
    }

    private val extractor = MfccExtractor()
    private fun features(frames: List<ShortArray>) = frames.map { extractor.features(it) }

    private fun enrolled(): PersonalKeywordModel {
        var model = PersonalKeywordModel.empty()
        for ((seed, stretch) in listOf(1 to 1.0, 2 to 0.9, 3 to 1.1)) {
            val (next, result) = model.add(EnrollmentRecorder.speechFeatures(silence(10) + take(heyHafize, seed, stretch) + silence(10)))
            assertTrue("take $seed: $result", result is EnrollmentResult.Added)
            model = next
        }
        return model
    }

    private fun peakScore(spotter: KeywordSpotter, frames: List<ShortArray>): Float {
        spotter.reset()
        return frames.maxOf { spotter.score(it) ?: 0f }
    }

    @Test fun mfccIsStableAndTellsSoundsApart() {
        val a = take(listOf(Part(700.0, 1800.0, 2)), 1, noise = 0.0)[0]
        val b = take(listOf(Part(300.0, 900.0, 2)), 1, noise = 0.0)[0]
        assertArrayEquals(extractor.features(a), extractor.features(a), 0f)
        val same = KeywordMath.dtw(listOf(extractor.features(a)), listOf(extractor.features(a)))
        val different = KeywordMath.dtw(listOf(extractor.features(a)), listOf(extractor.features(b)))
        assertEquals(0.0, same, 1e-9)
        assertTrue(different > 0.1)
    }

    @Test fun dtwToleratesTimingButNotAnotherWord() {
        val base = KeywordMath.normalise(features(take(heyHafize, 1)))
        val slower = KeywordMath.normalise(features(take(heyHafize, 5, stretch = 1.2)))
        val other = KeywordMath.normalise(features(take(otherWord, 1)))
        assertTrue(KeywordMath.dtw(base, slower) * 2 < KeywordMath.dtw(base, other))
        assertEquals(Double.POSITIVE_INFINITY, KeywordMath.dtw(emptyList(), base), 0.0)
    }

    @Test fun needsThreeConsistentSamplesBeforeItCountsAsAModel() {
        var model = PersonalKeywordModel.empty()
        assertFalse(model.ready)
        val (_, short) = model.add(features(take(heyHafize, 1)).take(5))
        assertEquals(EnrollmentResult.Rejected(EnrollmentProblem.TOO_SHORT), short)
        val (_, long) = model.add(List(200) { FloatArray(12) })
        assertEquals(EnrollmentResult.Rejected(EnrollmentProblem.TOO_LONG), long)
        model = enrolled()
        assertTrue(model.ready)
        assertTrue(model.threshold > 0)
        // A different word is refused as a sample instead of loosening the threshold.
        val (unchanged, different) = model.add(features(take(otherWord, 7)))
        assertEquals(EnrollmentResult.Rejected(EnrollmentProblem.TOO_DIFFERENT), different)
        assertEquals(3, unchanged.templates.size)
        var full = model
        for (seed in 10..11) full = full.add(features(take(heyHafize, seed))).first
        assertEquals(5, full.templates.size)
        assertEquals(EnrollmentResult.Rejected(EnrollmentProblem.FULL), full.add(features(take(heyHafize, 12))).second)
    }

    @Test fun recordingIsTrimmedToTheSpokenPart() {
        val speech = take(heyHafize, 1)
        val trimmed = EnrollmentRecorder.speechFeatures(silence(25) + speech + silence(25))
        assertTrue(trimmed.size in speech.size - 2..speech.size + 3)
        assertTrue(EnrollmentRecorder.speechFeatures(silence(50)).isEmpty())
    }

    @Test fun spotterMatchesANewTakeAndRejectsAnotherWord() {
        val spotter = PersonalKeywordSpotter(enrolled())
        assertTrue(spotter.available)
        assertTrue(peakScore(spotter, take(heyHafize, 21, 1.05)) >= 0.8f)
        assertTrue(peakScore(spotter, take(heyHafize, 22, 0.95)) >= 0.8f)
        assertTrue(peakScore(spotter, take(otherWord, 21)) < 0.8f)
        assertTrue(peakScore(spotter, take(otherWord, 23, 1.1)) < 0.8f)
    }

    @Test fun engineWakesOnlyForTheOwnersPhrase() {
        var woke = 0
        val engine = WakeEngine(PersonalKeywordSpotter(enrolled()), onWake = { woke++ })
        engine.enable()
        assertEquals(WakeStatus.LISTENING, engine.status)
        (silence(30) + take(otherWord, 31) + silence(30)).forEach { engine.accept(it) }
        assertEquals(0, woke)
        (take(heyHafize, 32) + silence(30)).forEach { engine.accept(it) }
        assertEquals(1, woke)
    }

    @Test fun storesOnlyFeaturesAndRejectsDamagedFiles() {
        val model = enrolled()
        val bytes = model.encode()
        val back = PersonalKeywordModel.decode(bytes)!!
        assertEquals(model.templates.size, back.templates.size)
        assertEquals(model.threshold, back.threshold, 1e-9)
        assertNull(PersonalKeywordModel.decode(bytes.copyOf(bytes.size - 3)))
        assertNull(PersonalKeywordModel.decode(bytes + byteArrayOf(1)))
        assertNull(PersonalKeywordModel.decode(byteArrayOf(1, 2, 3, 4)))
        val bad = bytes.copyOf().also { it[0] = 0 }
        assertNull(PersonalKeywordModel.decode(bad))
    }

    @Test fun extractorCannotBeCreatedWithAnUnsupportedCoefficientCount() {
        val incompatible = PersonalKeywordModel.empty(26).encode()
        assertNull(PersonalKeywordModel.decode(incompatible))
    }

    @Test fun clearingAProfileAlsoRemovesAnyStagingFile() {
        val dir = Files.createTempDirectory("hafize-wake").toFile()
        try {
            val store = PersonalModelFile(dir)
            store.save(enrolled())
            val partial = File(store.file.parentFile, store.file.name + ".tmp")
            partial.writeBytes(byteArrayOf(1))
            assertTrue(store.delete())
            assertFalse(partial.exists())
            assertSame(MissingKeywordModel, PersonalKeywordSpotter.load(dir))
        } finally { dir.deleteRecursively() }
    }

    @Test fun fileStoreFallsBackToMissingModel() {
        val dir: File = Files.createTempDirectory("hafize-wake").toFile()
        try {
            assertSame(MissingKeywordModel, PersonalKeywordSpotter.load(dir))
            val store = PersonalModelFile(dir)
            var two = PersonalKeywordModel.empty()
            for (seed in 1..2) two = two.add(features(take(heyHafize, seed))).first
            store.save(two)
            assertSame(MissingKeywordModel, PersonalKeywordSpotter.load(dir))
            store.save(enrolled())
            assertTrue(PersonalKeywordSpotter.load(dir) is PersonalKeywordSpotter)
            store.file.writeBytes(byteArrayOf(9, 9, 9))
            assertSame(MissingKeywordModel, PersonalKeywordSpotter.load(dir))
            assertTrue(store.delete())
            assertFalse(store.file.exists())
            assertSame(MissingKeywordModel, PersonalKeywordSpotter.load(dir))
        } finally { dir.deleteRecursively() }
    }
}
