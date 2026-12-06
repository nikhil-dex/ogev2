# OgeNotes WhatsApp updates roadmap

Status: planned for later implementation.

## User experience

Enable the optional module on desktop or mobile, link WhatsApp Web in a TinyFish browser session, and enter up to two group-name keywords. Resolve ambiguous matches once before exporting. Opening any OgeNotes page should check whether analysis is due. Users can read the results on either device without keeping their own laptop running.

## Implementation milestones

1. **Verify the integration.** Use a test group to prove that TinyFish can reuse a linked session across runs, find the intended group, trigger WhatsApp Web’s date-range export, and deliver the text-only ZIP to Oge. Test an expired session and an unavailable export. These capabilities still need live verification. [WhatsApp export instructions](https://faq.whatsapp.com/1180414079177245/?cms_platform=web)
2. **Trigger checks from OgeNotes.** Use three daily windows in Asia/Kolkata starting at 10:30 AM, 4:30 PM, and 9:00 PM. The evening window ends at midnight. Run once when any page opens during a window, or when a window begins while Oge is open. Skip missed windows. Keep the page usable while the job runs.
3. **Enforce one shared allowance.** Reserve each attempt atomically on the server across devices and tabs. Allow at most three attempts per account per IST day, including failures. A refresh or concurrent request should reuse an active run. Put **Reanalyze now** on the home strip for emergencies. It uses the current available slot or brings the next unused check forward. Show the remaining allowance and disable the button when exhausted.
4. **Analyze new messages.** Export the matching groups without media. Track the last successful analysis per group, deduplicate overlapping export dates, and advance the checkpoint only after results are saved. Use the selected Gemini or Groq provider to summarize each chat and extract assignment dates, exams, registration deadlines, and changes. Keep a source excerpt and distinguish the previous date from its replacement. Flag unclear dates for review.
5. **Surface results.** Show a slim home strip when the module is enabled, including the last successful check time and important updates. Let the user review an announcement and add or update a Study Calendar reminder. Distinguish a completed check with no updates from an incomplete export, an expired login, or an AI failure.
6. **Tune timing after two weeks.** The initial times are estimates. Use timestamps of distinct relevant announcements to suggest better windows while preserving the daily cap.

## Acceptance checks

- Opening Oge on a phone can trigger the same job as opening it on a PC. Closing Oge before a window starts leaves that window idle until a visit.
- Opening two tabs and pressing the emergency button during a run produces one attempt. A fourth attempt is blocked even if an earlier one failed.
- A failed group resumes from its own last success. Reprocessing an overlapping export produces one announcement and one reminder update.
- With the module disabled, opening Oge leaves WhatsApp idle.
