package timesupapi.reddit

import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs

class RedditHandlesTest {
    @Test
    fun slashSubParses() {
        val target = parseRedditInput("r/programming")
        assertEquals("programming", assertIs<RedditTarget.Subreddit>(target).name)
    }

    @Test
    fun slashUserParses() {
        val target = parseRedditInput("u/spez")
        assertEquals("spez", assertIs<RedditTarget.User>(target).name)
    }

    @Test
    fun bareNameIsSubreddit() {
        val target = parseRedditInput("programming")
        assertEquals("programming", assertIs<RedditTarget.Subreddit>(target).name)
    }

    @Test
    fun leadingSlashParses() {
        assertIs<RedditTarget.Subreddit>(parseRedditInput("/r/programming"))
        assertIs<RedditTarget.User>(parseRedditInput("/u/spez"))
    }

    @Test
    fun subredditUrlParses() {
        val target = parseRedditInput("https://www.reddit.com/r/programming/comments/abc/title/")
        assertEquals("programming", assertIs<RedditTarget.Subreddit>(target).name)
    }

    @Test
    fun userUrlParses() {
        val target = parseRedditInput("https://old.reddit.com/user/spez/")
        assertEquals("spez", assertIs<RedditTarget.User>(target).name)
    }

    @Test
    fun badInputsRejected() {
        val bad =
            listOf(
                "",
                "r/",
                "r/ab",
                "r/has-dash",
                "u/x",
                "https://example.com/r/programming",
                "https://www.reddit.com/explore",
            )
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseRedditInput(input) }
        }
    }

    @Test
    fun listingAndProfileUrls() {
        assertEquals(
            "https://www.reddit.com/r/programming/hot.json?raw_json=1",
            listingUrl(RedditTarget.Subreddit("programming")),
        )
        assertEquals(
            "https://www.reddit.com/user/spez/hot.json?raw_json=1",
            listingUrl(RedditTarget.User("spez")),
        )
        assertEquals("https://www.reddit.com/r/programming/", profileUrl(RedditTarget.Subreddit("programming")))
        assertEquals("subreddit", kindOf(RedditTarget.Subreddit("programming")))
        assertEquals("user", kindOf(RedditTarget.User("spez")))
    }
}
