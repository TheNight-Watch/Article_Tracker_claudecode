# Chrome Web Store Listing — Article Tracker

## Extension Name
Article Tracker

## Short Description (132 chars max)
Save articles to Notion with AI-powered value assessment, smart reminders, and a Pocket-style reading queue.

## Detailed Description

Stop drowning in bookmarks. Article Tracker uses AI to score every article you save based on novelty and relevance to YOUR background — so you always know what's worth reading first.

KEY FEATURES

-- AI Value Scoring (1-10) --
Every article is analyzed by Google Gemini AI and scored based on how novel and relevant it is to your professional background. No more guessing which articles deserve your time.

-- Pocket-Style Reading Queue --
A beautiful side panel gives you instant access to your reading queue. Filter by status (Unread, Reading, Archived), sort by score or date, and search across all saved articles.

-- Notion Synchronization --
Articles are saved directly to your Notion database with full metadata: title, source, AI score, novelty level, category, summary, key insights, and your personal notes.

-- Smart Reading Reminders --
Contextual notifications based on your reading backlog. The reminder engine considers backlog size, article staleness, and your reading velocity to nudge you at the right time.

-- Per-Article Notes --
Add personal notes to any article and sync them back to Notion with one click.

-- Preference Learning --
The AI learns your reading preferences over time, improving its scoring accuracy as you use it.

HOW IT WORKS

1. Click the extension icon on any article page
2. Article Tracker extracts the content and sends it to Gemini for AI assessment
3. The article is saved to your Notion database with a value score
4. Access your reading queue anytime from the side panel
5. Get smart reminders when your backlog builds up

SETUP

You'll need:
- A Notion account with an API integration token (free)
- A Google Gemini API key (free tier: 1,000 requests/day)
- The built-in setup wizard walks you through everything in under 2 minutes

PRIVACY

Article Tracker is 100% private:
- Zero tracking, analytics, or telemetry
- All data stays in your browser
- API keys are stored locally, never on external servers
- Only communicates with Notion and Gemini APIs that YOU configure
- Full privacy policy: https://thenight-watch.github.io/Article_Tracker_claudecode/privacy-policy.html

PERMISSIONS EXPLAINED

- storage: Save settings and article cache locally
- activeTab: Read article content when you click the icon
- tabs: Open articles from the reading queue
- sidePanel: Display the reading queue sidebar
- alarms: Schedule reading reminders
- notifications: Show reading reminders
- contextMenus: Right-click "Save to Article Tracker"
- scripting: Extract article content on demand

Open source on GitHub: https://github.com/TheNight-Watch/Article_Tracker_claudecode

---

## Category
Productivity

## Language
English

## Privacy Policy URL
https://thenight-watch.github.io/Article_Tracker_claudecode/privacy-policy.html

## Single Purpose Description (for Chrome Web Store review)
This extension saves web articles to the user's Notion database with AI-powered value scoring and provides a reading queue for managing saved articles.

## Host Permission Justifications

### https://api.notion.com/*
Required to save articles to the user's Notion database, update reading status, sync notes, and query saved articles. Uses the user's own Notion API token.

### https://generativelanguage.googleapis.com/*
Required to send article content to Google Gemini AI for value assessment scoring and summarization. Uses the user's own Gemini API key.
