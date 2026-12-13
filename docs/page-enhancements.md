# Frappe-based enhancements to existing Truthboard pages

I compared Truthboard's existing pages against Frappe HR and the Frappe desk UI. I used concepts only and copied no code; Frappe is GPL-3.0. I left out anything already in `docs/gap-analysis.md`: job templates, duplicate job, departments, notification preferences, the notification center, quick search, branding, bulk team invite, the data-request tracker and operator home.

Main Frappe sources: [Job Opening](https://docs.frappe.io/hr/job-opening), [Job Requisition](https://docs.frappe.io/hr/job-requisition), [Interview](https://docs.frappe.io/hr/interview), [Interview Type](https://docs.frappe.io/hr/interview-type), [Interview Feedback](https://docs.frappe.io/hr/interview-feedback), [HR Settings](https://docs.frappe.io/hr/hr-settings) (reminder toggles are on its Recruitment tab), [Desk](https://docs.frappe.io/framework/user/en/desk) (list view, report builder, form timeline, assign, tags) and [List API](https://docs.frappe.io/framework/v14/user/en/api/list). I didn't open Frappe's Employee Referral page, so that row relies on what I already know of it.

## Enhancements by page

### Jobs list (`jobs.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Status counts at the top (Published 3 · Draft 1 · Closed 2) that also work as filters; filters for location and "AI ratings on/off"; a title search | Group-by sidebar counts, list filters | Once there are more than about 5 jobs, the flat list gets hard to scan | Yes. These are job fields, not candidate fields | High |
| Sort by Updated, Published on or Closes on | List sort | Recruiters can work oldest-first or by deadline | Yes. Never offer a sort by candidate count or by score | Medium |
| A "Recruiter" column (the job's owner) and a "My jobs" saved view | Owner, assign-to, saved filters | On a shared team, people can see whose job it is | Yes | Medium |
| A short "last 30 days" line per job (reveals and decisions) | Dashboards and charts on lists | Shows Results without opening each job | Yes, counts only. Reuse the minimum-count hiding that `report.js` and `sources.js` already use | Low |

### Job editor (`app.js` `jobPage`, `requirements.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| A **Closes on** date. Warn the recruiter 3 days before, then close for the reason "other", using the existing notice to candidates | Job Opening "Closes On", which closes the opening automatically | Old jobs stop collecting candidates' work, and candidates are told | Yes. It is a job action that uses the existing close path. The recruiter can extend the date | High |
| A **Show pay range on the invite page** toggle. Make it required in pay-transparency states (CO, CA, NY, WA and others; counsel to confirm the list), with a currency label | Job Opening "Publish Salary Range" and currency | Many US states require pay in postings, and the invite page is effectively a posting | Yes. It's a legal check like the existing wording check | High |
| A **Changes since publishing** panel that compares `publishedSnapshot` with the draft (title, description, emphasis, requirements), plus a per-job change history saying who changed what and when | Version tracking (track changes), the form timeline | People can see what "unpublished edits" means before pressing Update. Emphasis changes are audit-sensitive | Yes. Employer-internal | High |
| A **Linked records** strip: the job request it came from, the interview kit (number of rounds), invite and referral links, and Results | Connections (linked documents on a record) | Everything related to the job is one click away | Yes. The request link already exists one way, so this adds the reverse link | Medium |
| A hiring team on the job (owner, recruiters, hiring managers), managed from the job instead of only from Team | Assign-to and owner | Today job access is set per person on the Team page, so the job itself doesn't show who works on it | Yes. Access scoping stays server-side | Medium |
| Readable job IDs (JOB-2026-014) shown on the job and in exports | Naming series | Easy to match with the ATS requisition | Yes | Low |

### Job requests (`requisitions.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Status counts and filters (Waiting · Changes requested · Approved), and an "age" column for open requests | Group-by sidebar counts, list filters | Approvers see what's waiting and how long it has waited | Yes | High |
| A reminder to the approver after N days waiting, and to the manager when changes were requested | Notifications and reminders | Requests don't stall silently | Yes. Employer-internal. Uses the existing template system with locked lines | Medium |
| The request page shows the resulting job's live status (Draft, Published, Closed) | Requisition linked to the opening; closing an opening sets the requisition to Filled | The manager can follow their request through to hiring | Yes. Show the job's status only, never anything about candidates | Medium |
| Department and cost-centre text fields | Requisition department | Finance approvals often need them | Departments are already a Later item, so add them together | Low |

### Interview kit and feedback (`interviews.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Feedback status per interviewer on the candidate (Waiting · Given), a **feedback due** date, and a reminder to anyone overdue | Interviewers table, the "Send Interview Feedback Reminder" setting | Missing feedback is the main real-world failure. The independence rule (you see others' notes only after giving yours) makes this more important | Yes. Show who still owes feedback, never their content | High |
| An optional scheduled date and from/to time per round per revealed candidate, and an .ics file built in the browser | Interview "Scheduled On" with from/to time, the "Send Interview Reminder" setting | Interviewers know when to prepare. The kit questions can arrive with the reminder | Mostly fits. Keep it a note: the ATS or calendar remains the real scheduler. No calendar sync and no egress unless it goes through `packages/egress` later | Medium |
| A round status (Planned · Done · Cancelled), with no outcome | Interview status | Shows which rounds actually happened | Only if it excludes Frappe's Cleared/Rejected, which are verdicts | Medium |
| A per-job "Interview" tab listing revealed candidates × rounds with feedback completeness only | Report view | Recruiters see in one place which candidates still lack feedback | Yes. Completeness only, no statuses or notes | Low |

### Review and candidate detail (`app.js` `reviewPage`, `candidateDetail`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| A **history for this candidate on this job** on the detail page: viewed, saved, shared with the hiring manager, comments, reveal, decision, sent to ATS, updates sent, interview feedback given, "asked to be considered without AI" | The form timeline (every change and comment in one history) | Today these are spread across Activity, Comments, Next step and Interviews | Yes, if every entry follows the viewer's masking. A hiring manager's view never shows reveal or contact entries | High |
| Neutral filters: **Not yet read by me**, Saved, Shared with a hiring manager, Has a decision, Asked to be considered without AI | List filters and saved filters | Teams work through a pool without losing their place | Yes. None of these are scores and the neutral order is kept. Ban filters on a requirement's rating | High |
| An **Evidence changed since you last read** marker, with optional follow per candidate | Document follow / watch | Recruiters notice a re-evaluated profile instead of reading a stale one | Yes. The candidate's own action triggers it. The marker doesn't move the candidate in the list | Medium |
| Bulk actions on selected candidates: Save, Share with a hiring manager, Add to compare | Bulk actions | Cuts repeated clicks when there are many candidates | Yes. No bulk reveal, bulk decision or bulk "not moving forward", because each person needs an individual decision | Medium |
| Assign a profile to a teammate to read ("Priya to read") | Assign-to | Splits reading across the team | Yes, if assignment is by hand or round-robin in the neutral order, never by an attribute | Low |

### Hiring manager inbox and Compare (`manager.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Inbox filters and counts: New · Feedback owed · Commented, grouped by job | Group-by counts, list filters | Managers see straight away what needs them | Yes | High |
| A "Requested by" date and an optional "please read by" date on a share, with a reminder | Assign-to with date, reminders | Shared profiles don't sit unread | Yes. Masked, so the reminder names Candidate #id only | Medium |

### Next step and follow-ups (`handoff.js`, recruiter Activity)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| An assignee on each follow-up, a reminder on its due date, and an "Overdue" group in the queue | Assign-to, ToDo, reminders | Due dates already exist (`dueAt`) but nothing prompts anyone | Yes | Medium |
| After "Send to my ATS", store and show the ATS record reference | Connections | Shows where the person continues, so the handoff is clearer | Yes. A reference only. No ATS stage is mirrored | Low |

### Invite and sources (`invite.js`, `sources.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Each tagged or referral link can be **switched off**, with an optional end date that defaults to the job's Closes on | Status on referral and source records | Old job-board links stop working cleanly | Yes. Tallies stay as they are | Medium |
| A created-by and created-on line per link | Owner and creation fields | Shows who made each link | Yes. This is about the link, not anyone who used it | Low |

### Company, team and operator console (`company.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Team list: role filter, jobs-on count, last active, pending invites grouped | List filters, group-by counts | Admins can manage access at a glance | Yes | Medium |
| Operator company review: assign to an operator, internal operator notes on the record's history, and filters beyond "waiting/all" (Needs info, Suspended) | Assign-to, comments on the timeline | Several operators can share the queue without double work | Yes. Operators still never see candidate data | Medium |

### Company settings (`settings.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| A **Reminders** section with toggles and lead times: interview reminder, feedback reminder, job-closing warning, request waiting, follow-up due. Each has a template with locked lines and the existing live preview | HR Settings recruitment reminder toggles and templates | One place for every prompt to the team | Yes. Employer-facing only. Nothing goes to candidates beyond the existing fixed updates | High |
| Audit log: filter by person, area and date; show **old → new** values per change; export to CSV | Version tracking, report view | Answers "who changed the emphasis or approvals, and when" for audits | Yes | High |
| A default Closes on period for new jobs (for example 45 days) | HR Settings defaults | Most jobs get an end date without anyone having to set one | Yes, within limits | Low |

### Results (`report.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| A date-range picker and **group by** (job, location, recruiter) in the Admin summary | Report view group-by, dashboards | Employers can renew on any period, not just the current month | Yes, counts only, with the same rule that hides small counts. Never group by candidate attributes or source per person | Medium |
| A small trend chart (reveals and decisions per week) | Dashboard charts | Easier to read than a table | Yes | Low |

### Compliance (`compliance.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| "Considered without AI ratings" items: an assignee, age and due date, and a reminder before it's overdue | Assign-to, reminders | It's a legal obligation, so it shouldn't depend on someone happening to notice | Yes | High |
| Operator > Fairness "Flag for review": its own record history (flagged, note, resolved) | The form timeline | The audit trail for each flag is complete | Yes. Counts only, no candidate IDs | Low |

### Candidate pages (`libraryPage`, preview, activity, `account.js`)
| Enhancement | Frappe concept | Why it helps | Fits the rules? | Priority |
|---|---|---|---|---|
| Per-sample **version history**: v1 approved → v2 edited → approved → withdrawn, with a compare view of the wording | Version tracking | Candidates can see exactly what was shared and when. It backs up the reveal snapshots | Yes. The candidate's own data | Medium |
| Activity filters: Evidence · Reveals · Updates · Notices | List filters | The feed grows long and mixes kinds of event | Yes. Still never employer-internal entries | Medium |
| Your applications: group by status (Viewed · Revealed · Access ended) with counts | Group-by counts | Easier to scan | Yes | Low |

## Don't borrow

- **Interview ratings:** skill star ratings, an "expected vs obtained average rating" and Cleared/Rejected outcomes. These break the no-score, no-average, no-verdict rule, so keep the four statuses per requirement.
- **Job Applicant status pipeline** (Open → Replied → Accepted/Rejected) and Job Offer or Appointment Letter. The ATS owns stages.
- **Sorting or filtering candidates by rating or confidence**, or group-by counts by rating band. That is ranking by another name.
- **Candidate names as record titles,** or naming series built from names. That breaks masking. Keep "Candidate #id".
- **"Publish Applications Received"** (public applicant counts) and per-person invite tracking. Invites are totals only, by design.
- **"Prevent duplicate applications by email."** It needs candidate identity before a reveal.
- **Employee Referral records** with the candidate's name, CV and status (Pending/Accepted/Rejected), and referral bonuses. Referrals stay tally-only. Bonuses are out of scope.
- **Grouping, filtering or timeline entries by source or referrer** on candidates. That would identify who used which link.
- **Free-form tags on candidates.** They let people label the person. If tags ever appear, use a fixed list or run the comment wording check.
- **Free-text email to candidates from the record** ("email from a document"). There is no free-text messaging in v1, and fixed updates only.
- **Bulk reveal or bulk reject.** Each decision is made by a person, one candidate at a time.
- **Report views or exports with candidate rows,** or a print format of a candidate profile with identity.
- **Follow or watch notifications that expose a reveal** to anyone the reveal doesn't belong to, such as a hiring manager.
- **Score charts on lists,** such as a per-job distribution of ratings. Charts stay counts and timings only.

## High-priority summary

1. **Jobs:** Closes on with auto-close, the pay-transparency toggle and the published-vs-draft change history.
2. **Interviews and reminders:** interviewer feedback status and reminders, plus the Settings reminders section.
3. **Records and history:** the per-candidate history on candidate detail, neutral review filters and an audit log showing old → new values.
4. **Queues:** request counts and age, the manager inbox's counts, and an assignee with a due date on "considered without AI" items.
