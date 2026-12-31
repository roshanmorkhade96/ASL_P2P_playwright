# Activity log — test cases

Source: REQ-2026-001 (release 0.1.3), approved plan `test-plans/REQ-2026-001.md`. The log page is
https://p2p.dnt.publicvm.com/logs and needs the log key; ask whoever set up the demo. Open it, enter "Log key" and click
"Open the log". Everyone's calls appear in it, so note the time before you start.

### LOG-01 — "What happened" tells the story of a submitted requisition (S-84)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** You have the log key. This case adds a requisition to the shared data.

**Steps:**
1. Note the time, sign in as Requester, raise 20 "MacBook Pro 14" (M4)" with a unique title and submit it.
2. Open the log page; "What happened" is the default view.
3. Find entries after the noted time for your requisition.

**Expected:**
- Sentences describe the request being raised, what was in it, and its move to the next stage.

### LOG-02 — "Every call" shows the full API trace (S-85)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key.

**Steps:**
1. In another tab sign in as Procurement and open "Suppliers".
2. On the log page choose "Every call".

**Expected:**
- The trace includes routine reads, such as the supplier list request, which "What happened" leaves out.

### LOG-03 — Health strip gives one overall reading (S-86)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key.

**Steps:**
1. Read the strip across the top.

**Expected:**
- One overall reading shows: whether the service is up, how long it has run, number of calls, refusals and failures, the slowest call and the last problem.

### LOG-04 — Filter by role (S-87)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key and holds entries from Requester and at least one other role.

**Steps:**
1. Set the role filter to "Requester".

**Expected:**
- Every entry shown was made by the Requester; other roles' entries are hidden.

### LOG-05 — Filter by status (S-88)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key. There is at least one successful and one refused call (for example send an "approve" action with X-Role "Requester" on a waiting request).

**Steps:**
1. Open the status filter and note the values offered.
2. Choose "Submitted" if offered; otherwise choose the refused status of your call.

**Expected:**
- Only entries with the chosen status are shown.

### LOG-06 — Free-text filter (S-89)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key, after raising a requisition titled "Crew room consumables — Dublin" plus a unique ending.

**Steps:**
1. Type "Crew room" in the free-text filter.
2. Then type a word that cannot occur, such as "zzqxnothing".

**Expected:**
- Only entries containing "Crew room" are shown.
- The second search shows no entries.

### LOG-07 — Download the log (S-90)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** The log page is open with a valid key.

**Steps:**
1. Click "Download".
2. Open the saved file.

**Expected:**
- A file is saved that contains log entries with times, including recent ones.

### LOG-08 — Log entries survive an application restart (S-91)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A restart of the demo has been arranged with whoever runs it (it wipes everyone's data). The log page is open with a valid key.

**Steps:**
1. Perform a recognisable action and note its log entry and time.
2. Have the application restarted.
3. Reopen the log page.

**Expected:**
- The entry from step 1 is still there, although the demo data itself is back to the seed.

### LOG-09 — The log API refuses calls without a key (S-98)
- **Status:** Draft
- **Priority:** Medium
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** A browser, no log key. Read only.

**Steps:**
1. Open https://api-p2p.dnt.publicvm.com/api/logs.

**Expected:**
- HTTP 401 with "A valid log key is required." and no log entries.

### LOG-10 — The log API returns entries with a valid key (S-99)
- **Status:** Draft
- **Priority:** Low
- **Criticality:** Normal
- **Requirement:** REQ-2026-001
- **Automated in:** —

**Starting point:** You have the log key. Read only.

**Steps:**
1. In the API docs call the logs endpoint, giving the key.

**Expected:**
- HTTP 200 with log entries, newest first.

## Notes for automation
- Confirmed in the live app (0.1.3): the page "Activity log" asks for "Log key" with "Open the log"; it is reachable without signing in; the API answer 401 "A valid log key is required.".
- Not confirmed: everything behind the key (view names, health strip, filter values, "Download" label). No key was available.
- The API accepts the key as `X-Log-Key` header or `key` parameter, and offers a "clear logs" operation: do not use it while others test.
