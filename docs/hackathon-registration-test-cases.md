# Hackathon registration: manual test cases

These steps check hackathon registration and eligibility in a browser: the "Who can join" step when creating a hackathon, Settings → Registration, the student Register and Cancel registration buttons, the card button text, the admin Registrations list with Remove, the Documents link, and the registration limit.

## Before you start

- Open the app at **http://127.0.0.1:5173**.
- The backend must be running on the `lakshmi/hackathon-registration` branch.
- **Products:** at least one active NIAT product (for example "NIAT Program") and one active non-NIAT product (for example "Academy").
- **Campuses:** in NIAT Campus Management, add two NIAT campuses (for example NIAT, Hyderabad and NIAT, Chennai). Give Hyderabad two batches (2024-2028 and 2026-2030) and Chennai one batch (2025-2029).
- **Accounts:**
  - an admin with **Hackathons** access
  - student **A**: NIAT product, NIAT Hyderabad, batch 2024-2028
  - student **B**: NIAT product, NIAT Chennai, batch 2025-2029
  - student **C**: Academy product
  - student **D**: NIAT product, NIAT Hyderabad, batch 2026-2030
- Use a private window for each student so the sessions stay apart.
- "Old hackathon" below means one created before this change. It has no registration fields.

## Admin: create a hackathon (Who can join step)

| ID | Area | Steps | Expected result |
|---|---|---|---|
| CR-01 | New step | Hackathons → **Create hackathon** → **Start from scratch**. Look at the stepper. | A **Who can join** step sits between **Banner** and **Review**. |
| CR-02 | Defaults | Go to **Who can join**. | **All products** is ticked. **Registration required** is ticked. Campuses and Batches are shown with **All NIAT campuses** and **All batches** ticked. The note "Students who don't match can see the hackathon but can't register." is shown. |
| CR-03 | NIAT only shows campuses | Untick **All products**. Tick only **Academy**. | The Campuses and Batches boxes disappear. |
| CR-04 | NIAT brings them back | Also tick **NIAT Program**. | Campuses and Batches come back. |
| CR-05 | Only NIAT campuses | Look at the Campuses list. | Only NIAT campuses are listed. Non-NIAT colleges are not. |
| CR-06 | Batches follow campuses | Untick **All NIAT campuses**. Tick **NIAT, Hyderabad**. | Batches shows only the Hyderabad batches, under a "NIAT, Hyderabad" heading. Chennai's batch is gone. |
| CR-07 | Untick a campus | Tick a Hyderabad batch, then untick **NIAT, Hyderabad**. | The batch list is empty ("Select a campus to see its batches.") and the picked batch is dropped. |
| CR-08 | Nothing picked | Untick **All products** and leave every product unticked. Click **Save and continue**, then **Publish hackathon**. | Publishing stops on **Who can join** with "Select at least one product, or choose all products". |
| CR-09 | Publish with limits | Fill all steps. In **Who can join**, pick NIAT Program, campus Hyderabad, batch 2024-2028. Publish. | The hackathon opens. In **Settings → Registration** the same choices are ticked. |
| CR-10 | Registration off | Create another hackathon with **Registration required** unticked. Publish. | **Settings → Registration** shows it unticked. Students can enroll without registering. |
| CR-11 | Draft keeps the step | In a new draft, on **Who can join** pick products, untick **Registration required**, and pick a campus and a batch. Click **Save and continue**, then go to Hackathons and open the draft again. | Every choice is kept. In the drafts list, **Who can join** is marked done. |
| CR-12 | Resume on the step | Open a draft and stop on **Who can join** (go there and reload the page). | The draft opens on **Who can join**. The drafts list says "Resumes at Who can join". |
| CR-13 | Campus changed before publish | Pick a batch, save the step, then delete that batch in NIAT Campus Management. Publish the draft. | Publishing stops on **Who can join** with "One of the selected batches no longer exists. Reload and pick again." |
| CR-14 | Edit mode | Open an existing hackathon → **Edit** → **Who can join**. | It says to change products and registration in **Settings → Registration**, with a link there. |

## Admin: Settings → Registration

| ID | Area | Steps | Expected result |
|---|---|---|---|
| ST-01 | Opens with saved values | Open the hackathon from CR-09 → **Settings** → **Registration**. | NIAT Program, NIAT Hyderabad and 2024-2028 are ticked. **Registration required** is ticked. |
| ST-02 | Save | Tick **NIAT, Chennai** too. Click **Save registration**. | "Registration settings saved." Reload: both campuses are ticked. |
| ST-03 | Save button off | Untick **All batches** and leave no batch ticked. | **Save registration** is greyed out with "Select at least one batch, or choose all batches". |
| ST-04 | Old hackathon | Open an old hackathon → Settings → Registration. | **Registration required** is unticked. Saving it ticked turns registration on for that hackathon. |
| ST-05 | Error messages | Only if you can make the backend refuse (for example delete a picked batch in another tab, then save). | One clear message: "One of the selected batches no longer exists. Reload and pick again." (Other codes: "Pick NIAT campuses only.", "Each selected batch must belong to one of the selected campuses.", "One of the selected products is not valid. Reload and pick again.") |
| ST-06 | Same products as Visibility | Change products here and save. Open **Hackathon visibility**. | The same products are ticked there. Both panels edit one product list. |

## Student: Register / Registered / Not eligible

Use the hackathon from CR-09 (NIAT Program, Hyderabad, 2024-2028), with a published round.

| ID | Area | Steps | Expected result |
|---|---|---|---|
| SR-01 | Register button | Sign in as student **A**. Open the dashboard. | The hackathon card shows one main button, **Register**, and no other main button. |
| SR-02 | Register from the card | Click **Register** on the card. | The button changes to **✓ Registered**. The page does not open the hackathon. |
| SR-03 | Detail page | Open the hackathon. | No Register box at the top. A small **Cancel registration** button is at the end of the page. Team, enroll and submit buttons work as before. |
| SR-04 | Locked until registered | Make a second hackathon like CR-09. As student A, open it without registering. | A **Register** box is at the top. In Rounds, **I am Team Leader**, **I am Team Member**, **Enroll & Submit** and **Submit alone** are greyed out, with "Register to take part". |
| SR-05 | Register on the detail page | On the same page, click **Register**. | The Register box goes away, **Cancel registration** appears at the end of the page, and the round buttons become clickable straight away. |
| SR-06 | Wrong campus | Sign in as student **B** (Chennai). | Card and detail page say "You're not eligible for this hackathon" and "This hackathon is only for selected campuses". No Register button. Round buttons stay greyed out. |
| SR-07 | Wrong batch | Sign in as student **D** (Hyderabad, 2026-2030). | "This hackathon is only for selected batches". |
| SR-08 | Wrong program | Sign in as student **C** (Academy). | "This hackathon isn't open to your program". If the hackathon is not visible to Academy at all, it is not listed. |
| SR-09 | Old hackathon | As any student, open an old hackathon. | No Register button, no badge, no new message. Teams and submit work as before. |
| SR-10 | Registration off | Open the hackathon from CR-10. | Nothing new is shown. Teams and submit work without registering. |
| SR-11 | Rules changed while open | As student A, open the second hackathon (not registered). As admin, change its batch to 2026-2030 and save. As student A, click **Register** without reloading. | "You're not eligible for this hackathon" with "This hackathon is only for selected batches". |
| SR-12 | Phone size | Set the browser to 375px wide. Repeat SR-01, SR-04 and SR-06. | Buttons and messages fit without sideways scrolling. |

## Student: Cancel registration

Use a hackathon like CR-09 with a published team round, as student **A**.

| ID | Area | Steps | Expected result |
|---|---|---|---|
| CN-01 | Button on the page only | Register, then open the hackathon. Also look at its card on the dashboard. | On the detail page, a small **Cancel registration** button sits at the end of the page, after every section, with no **✓ Registered** badge. The card shows only **✓ Registered**, with no cancel button. |
| CN-02 | Ask first | Click **Cancel registration**. | A box asks "Cancel your registration for this hackathon?" with **No** and **Yes**. |
| CN-03 | No | Click **No**. | The box closes. Still registered: **Cancel registration** stays and the round buttons work. |
| CN-04 | Yes | Click **Cancel registration** → **Yes**. | The top box goes back to **Register**. The round buttons are greyed out with "Register to take part". Reload: still not registered. The card shows only **Register** again. |
| CN-05 | Register again | Click **Register**. | Registered again: **Cancel registration** is back at the end and the round buttons work. |
| CN-06 | After joining a team | Click **I am Team Leader** and create a team (or submit). Click **Cancel registration** → **Yes**. | "You can't cancel after joining a team or submitting." Still registered. |
| CN-07 | Phone size | At 375px wide, repeat CN-01 and CN-02. | The badge and button fit (they wrap if needed). The box fits the screen. |

## Student: card button text

| ID | Area | Steps | Expected result |
|---|---|---|---|
| CB-01 | Not registered | As student **A**, look at a hackathon like CR-09 you have not registered for. | The only main button is **Register**. Clicking elsewhere on the card still opens the hackathon. |
| CB-02 | Registered | Click **Register** on that card. | **Register** is replaced at once by **✓ Registered** and one **Continue to hackathon** button. Clicking the card still opens the hackathon. |
| CB-03 | Not eligible | As student **B** (Chennai), look at the CR-09 card. | **View details**. |
| CB-04 | Old hackathon | Look at an old hackathon's card (or one with registration off, CR-10). | **View hackathon**, as before. |

## Admin: Registrations list

| ID | Area | Steps | Expected result |
|---|---|---|---|
| RG-01 | Open the list | As admin, open the hackathon from CR-09 → **Registrations**. | A table with Name, Email, Product, Campus, Batch, Registered on and a **Remove** button on each row, newest first. A total like "1 registered". |
| RG-02 | Empty | Open **Registrations** on a hackathon nobody has registered for. | "No students have registered yet." and "0 registered". |
| RG-03 | Campus filter | Pick a campus in **Campus**. | Only that campus's students. The **Batch** list now shows only that campus's batches. |
| RG-04 | Batch filter | Pick a batch. | Only that batch's students. With no match: "No registered students match these filters." |
| RG-05 | Pages | With more than 20 registrations, click **Next**, then **Previous**. | 20 rows a page. "Page 1 of N" updates. **Previous** is greyed out on page 1 and **Next** on the last page. |
| RG-06 | Export | With a campus picked, click **Export CSV**. | A CSV downloads with Name, Email, Product, Campus, Batch and Registered At, only for that campus. |
| RG-07 | Students can't see it | As a student, open the hackathon. | There is no **Registrations** section. |
| RG-08 | Phone size | At 375px wide, open **Registrations**. | Filters stack. The table scrolls sideways inside its box. |
| RG-09 | Remove: ask first | Click **Remove** on a student who has not joined a team or submitted. | A box asks "Remove &lt;name&gt;'s registration?" with **Cancel** and **Remove**. **Cancel** closes it and changes nothing. |
| RG-10 | Remove | Click **Remove** → **Remove**. | The row goes away and the total drops by one. That student sees **Register** again after a reload. |
| RG-11 | Can't remove | Look at a student who joined a team, enrolled in a round (solo too) or submitted. | **Remove** is greyed out, with "Can't remove: student has already joined a team, enrolled or submitted." under it (also shown on hover). |
| RG-12 | Refused by the server | Open **Registrations**, then as that student enroll in a round. Without reloading, as admin click **Remove** → **Remove** on them. | "Can't remove: student has already joined a team, enrolled or submitted." The row stays. |
| RG-13 | Last row on a page | With 21 registrations, go to page 2 and remove its only row. | The list goes back to page 1 and the total reads 20. |

## Documents link

| ID | Area | Steps | Expected result |
|---|---|---|---|
| DL-01 | Field | Create hackathon → **Basics**. | A **Documents link** field sits right below **Hackathon URL**, same style, with placeholder "https://docs.google.com/..." and "Optional · Google Docs or Drive link". |
| DL-02 | Saved on the draft | Enter a Google Docs link. **Save and continue**. Reopen the draft from the drafts list. | The link is still there. |
| DL-03 | Bad link | Enter `docs.google.com/abc` (no https://) and publish the draft (or click **Save and continue** in Edit). | "Enter a complete URL beginning with http:// or https://" on the field. |
| DL-04 | Published | Publish with the link set. As a student, open the hackathon. | A **Documents** link sits next to the dates. It opens the link in a new tab. |
| DL-05 | Empty | Open a hackathon with no documents link. | No **Documents** link. |
| DL-06 | Edit | Edit the hackathon, change the link and save. Then clear it and save. | The student page shows the new link, then nothing. |
| DL-07 | Phone size | At 375px wide, open a hackathon with a documents link. | The link wraps under the dates without sideways scrolling. |

## Registration limit

Use a hackathon like CR-09 (registration required) and students who are eligible for it. Students **A**, **E** and **F** below are all eligible (NIAT Program, NIAT Hyderabad, 2024-2028).

| ID | Area | Steps | Expected result |
|---|---|---|---|
| LM-01 | Field in the wizard | Create hackathon → go to **Who can join**. | A **Maximum registrations** number field below **Registration required**, empty, with "Leave empty for no limit." |
| LM-02 | Saved on the draft | Enter `2`. **Save and continue**. Reopen the draft from the drafts list and go to **Who can join**. | The field still shows 2. |
| LM-03 | Bad value | Enter `0`. | "Enter a whole number of 1 or more, or leave it empty" on the field. **Save and continue** does not move on, and **Publish hackathon** goes back to this step. |
| LM-04 | Publish with a limit | Set 2 and publish. Open **Settings → Registration**. | The field shows 2. |
| LM-05 | Change in settings | Set 3, **Save registration**. Reload. Then clear the field and save. | "Registration settings saved." The field shows 3, then stays empty (no limit). |
| LM-06 | Below the current count | With 2 students registered, set the limit to 1 and click **Save registration**. | "Already 2 students registered. The limit can't be lower than that." on the field. The saved limit does not change. |
| LM-07 | Admin count | Set the limit to 100 and open **Registrations**. Then remove the limit. | "X / 100 registered" (all registrations, even with a campus or batch filter picked). Without a limit, "X registered" as before. |
| LM-08 | Spots left | Limit 2, nobody registered. As student **A**, open the dashboard and the hackathon. | "2 spots left" next to **Register** on the card and on the page. With one spot left it reads "1 spot left". No spots text when there is no limit. |
| LM-09 | Full | Limit 2. Students **A** and **E** register. As student **F**, open the dashboard and the hackathon. | No **Register** button. "Registrations are full" on the card and the page. The card's main button says **View details**. Round buttons stay greyed out. |
| LM-10 | Registered when full | As student **A**, look at the same hackathon. | **✓ Registered** and **Continue to hackathon**, as usual. |
| LM-11 | Fills while open | Limit 2, one student registered. Students **E** and **F** both open the hackathon page. **E** clicks **Register**, then **F** clicks **Register** without reloading. | **F** sees "Registrations are full", the Register button goes away, and the page loads the hackathon again. On the dashboard card the same happens and the card button says **View details**. |
| LM-12 | A spot frees up | With the hackathon full, student **A** cancels their registration (or an admin removes it). Student **F** reloads. | **F** sees **Register** with "1 spot left". |
| LM-13 | Phone size | At 375px wide, repeat LM-06, LM-08 and LM-09. | The field, the spots text and the full message fit without sideways scrolling. |
