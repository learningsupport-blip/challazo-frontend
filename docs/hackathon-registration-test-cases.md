# Hackathon registration: manual test cases

These steps check hackathon registration and eligibility in a browser: the "Who can join" step when creating a hackathon, Settings → Registration, the student Register button, and the admin Registrations list.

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
| SR-01 | Register button | Sign in as student **A**. Open the dashboard. | The hackathon card shows a **Register** button. |
| SR-02 | Register from the card | Click **Register** on the card. | The button changes to **✓ Registered**. The page does not open the hackathon. |
| SR-03 | Detail page | Open the hackathon. | The top box shows **✓ Registered**. Team, enroll and submit buttons work as before. |
| SR-04 | Locked until registered | Make a second hackathon like CR-09. As student A, open it without registering. | A **Register** box is at the top. In Rounds, **I am Team Leader**, **I am Team Member**, **Enroll & Submit** and **Submit alone** are greyed out, with "Register to take part". |
| SR-05 | Register on the detail page | On the same page, click **Register**. | It shows **✓ Registered** and the round buttons become clickable straight away. |
| SR-06 | Wrong campus | Sign in as student **B** (Chennai). | Card and detail page say "You're not eligible for this hackathon" and "This hackathon is only for selected campuses". No Register button. Round buttons stay greyed out. |
| SR-07 | Wrong batch | Sign in as student **D** (Hyderabad, 2026-2030). | "This hackathon is only for selected batches". |
| SR-08 | Wrong program | Sign in as student **C** (Academy). | "This hackathon isn't open to your program". If the hackathon is not visible to Academy at all, it is not listed. |
| SR-09 | Old hackathon | As any student, open an old hackathon. | No Register button, no badge, no new message. Teams and submit work as before. |
| SR-10 | Registration off | Open the hackathon from CR-10. | Nothing new is shown. Teams and submit work without registering. |
| SR-11 | Rules changed while open | As student A, open the second hackathon (not registered). As admin, change its batch to 2026-2030 and save. As student A, click **Register** without reloading. | "You're not eligible for this hackathon" with "This hackathon is only for selected batches". |
| SR-12 | Phone size | Set the browser to 375px wide. Repeat SR-01, SR-04 and SR-06. | Buttons and messages fit without sideways scrolling. |

## Admin: Registrations list

| ID | Area | Steps | Expected result |
|---|---|---|---|
| RG-01 | Open the list | As admin, open the hackathon from CR-09 → **Registrations**. | A table with Name, Email, Product, Campus, Batch and Registered on, newest first. A total like "1 registered". |
| RG-02 | Empty | Open **Registrations** on a hackathon nobody has registered for. | "No students have registered yet." and "0 registered". |
| RG-03 | Campus filter | Pick a campus in **Campus**. | Only that campus's students. The **Batch** list now shows only that campus's batches. |
| RG-04 | Batch filter | Pick a batch. | Only that batch's students. With no match: "No registered students match these filters." |
| RG-05 | Pages | With more than 20 registrations, click **Next**, then **Previous**. | 20 rows a page. "Page 1 of N" updates. **Previous** is greyed out on page 1 and **Next** on the last page. |
| RG-06 | Export | With a campus picked, click **Export CSV**. | A CSV downloads with Name, Email, Product, Campus, Batch and Registered At, only for that campus. |
| RG-07 | Students can't see it | As a student, open the hackathon. | There is no **Registrations** section. |
| RG-08 | Phone size | At 375px wide, open **Registrations**. | Filters stack. The table scrolls sideways inside its box. |
