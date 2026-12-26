package com.personalaibot.trading.update

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AppUpdateHelperTest {
    @Test
    fun semVerComparisonHandlesPrefixesMultiDigitAndPrerelease() {
        assertTrue(AppUpdateHelper.isUpdateAvailable("1.0.0", "v1.1.0"))
        assertTrue(AppUpdateHelper.isUpdateAvailable("1.2.9", "1.10.0"))
        assertTrue(AppUpdateHelper.isUpdateAvailable("1.1.0-beta.1", "v1.1.0"))
        assertFalse(AppUpdateHelper.isUpdateAvailable("1.1.0", "v1.1.0"))
        assertFalse(AppUpdateHelper.isUpdateAvailable("1.2.0", "v1.1.9"))
        assertEquals(0, AppUpdateHelper.compareSemVer("v1.1.0+2", "1.1.0"))
    }

    @Test
    fun parsesGitHubReleaseJsonAndPrefersReleasePersonalAIBotApk() {
        val payload = """
            {
              "tag_name": "v1.2.0",
              "name": "PersonalAIBot-Trading v1.2.0",
              "draft": false,
              "published_at": "2026-12-27T01:00:00Z",
              "html_url": "https://github.com/skyliner2008/LuxAlgo-AI-PersonalAIBot/releases/tag/v1.2.0",
              "body": "- Deep 3,000-bar chart scrollback\n- GitHub Releases auto-updater",
              "assets": [
                {
                  "name": "checksums.sha256",
                  "size": 128,
                  "browser_download_url": "https://github.com/skyliner2008/LuxAlgo-AI-PersonalAIBot/releases/download/v1.2.0/checksums.sha256"
                },
                {
                  "name": "app-debug.apk",
                  "size": 52000000,
                  "browser_download_url": "https://github.com/skyliner2008/LuxAlgo-AI-PersonalAIBot/releases/download/v1.2.0/app-debug.apk"
                },
                {
                  "name": "PersonalAIBot-Trading-v1.2.0-release.apk",
                  "size": 48234496,
                  "browser_download_url": "https://github.com/skyliner2008/LuxAlgo-AI-PersonalAIBot/releases/download/v1.2.0/PersonalAIBot-Trading-v1.2.0-release.apk"
                }
              ]
            }
        """.trimIndent()

        val parsed = AppUpdateHelper.parseGitHubReleaseJson(payload)
        assertNotNull(parsed)
        assertEquals("v1.2.0", parsed.tagName)
        assertEquals("1.2.0", parsed.versionName)
        assertEquals("PersonalAIBot-Trading-v1.2.0-release.apk", parsed.apkName)
        assertEquals(48_234_496L, parsed.apkSizeBytes)
        assertTrue(parsed.apkDownloadUrl?.endsWith("PersonalAIBot-Trading-v1.2.0-release.apk") == true)
        assertEquals("46.0 MB", AppUpdateHelper.formatBytes(parsed.apkSizeBytes))

        // Draft releases must be ignored
        assertNull(AppUpdateHelper.parseGitHubReleaseJson("""{"tag_name":"v9.9.9","draft":true}"""))
    }

    @Test
    fun localizedCopyCoversAllFiveLanguages() {
        val avail = AppUpdateState(
            currentVersion = "1.1.0",
            currentVersionCode = 2,
            status = AppUpdateStatus.UPDATE_AVAILABLE,
            latestRelease = AppReleaseInfo(
                tagName = "v1.2.0",
                versionName = "1.2.0",
                releaseName = "v1.2.0",
                releaseNotes = "notes",
                publishedAt = "2026-12-27T01:00:00Z",
                htmlUrl = AppUpdateHelper.RELEASES_PAGE_URL,
                apkName = "PersonalAIBot-Trading-v1.2.0.apk",
                apkDownloadUrl = "https://github.com/example.apk",
                apkSizeBytes = 10_485_760L,
            ),
        )
        for (lang in AppLang.entries) {
            assertTrue(AppUpdateHelper.rowTitle(lang).isNotBlank())
            assertTrue(AppUpdateHelper.statusSubtitle(avail, lang).contains("v1.2.0"))
            assertEquals("NEW v1.2.0", AppUpdateHelper.badgeLabel(avail, lang))
        }
    }

    @Test
    fun downloadAndInstallActionsAreDisabledWhenVersionMatchesOrIsNewer() {
        val rel110 = AppReleaseInfo(
            tagName = "v1.1.0",
            versionName = "1.1.0",
            releaseName = "v1.1.0",
            releaseNotes = "",
            publishedAt = "",
            htmlUrl = AppUpdateHelper.RELEASES_PAGE_URL,
            apkName = "PersonalAIBot-Trading-v1.1.0.apk",
            apkDownloadUrl = "https://github.com/example/PersonalAIBot-Trading-v1.1.0.apk",
            apkSizeBytes = 32_000_000L,
        )
        // Same version -> both download and install-downloaded MUST be disabled
        val sameVer = AppUpdateState(
            currentVersion = "1.1.0",
            status = AppUpdateStatus.UP_TO_DATE,
            latestRelease = rel110,
            downloadedFilePath = "/cache/updates/PersonalAIBot-Trading-v1.1.0.apk",
        )
        assertFalse(AppUpdateHelper.canDownloadUpdate(sameVer))
        assertFalse(AppUpdateHelper.canInstallDownloadedUpdate(sameVer.copy(status = AppUpdateStatus.READY_TO_INSTALL)))

        // Newer local version -> disabled
        val newerLocal = sameVer.copy(currentVersion = "1.2.0")
        assertFalse(AppUpdateHelper.canDownloadUpdate(newerLocal))

        // Older local version -> enabled!
        val olderLocal = AppUpdateState(
            currentVersion = "1.0.0",
            status = AppUpdateStatus.UPDATE_AVAILABLE,
            latestRelease = rel110,
        )
        assertTrue(AppUpdateHelper.canDownloadUpdate(olderLocal))
        assertTrue(
            AppUpdateHelper.canInstallDownloadedUpdate(
                olderLocal.copy(
                    status = AppUpdateStatus.READY_TO_INSTALL,
                    downloadedFilePath = "/cache/updates/PersonalAIBot-Trading-v1.1.0.apk",
                ),
            ),
        )
    }
}
