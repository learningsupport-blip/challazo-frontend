# Signup V2: manual test cases

These steps check the new student sign-up, the "Complete your profile" popup and the admin product screens in a browser.

## Before you start

- Open the app at **http://127.0.0.1:5173**. Use `127.0.0.1`, not `localhost`, because phone OTP does not work on `localhost`.
- The backend must be running on the `feature/signup-v2` branch.
- **Email codes:** on a local backend they are printed in the backend log, on a line starting `DEV EMAIL OTP for ...`. On staging they arrive by email.
- **Phone codes:** they come by SMS, or use a Firebase test phone number.
- **Test emails:** use a new email address for each sign-up test, for example `qa+1@example.com`, `qa+2@example.com`.
- **Products:** the backend creates the default products on start-up, and at least one NIAT product must be active. In Super Admin → University Management, at least one NIAT campus must have at least one batch.
- **Admin account:** you need one with **Product Management** and **Student Management** access.

## Sign-up: email verification

| ID | Area | Steps | Expected result |
|---|---|---|---|
| SU-01 | Field order | Open `/register`. | Fields appear in this order: First name and Last name, Email (with a **Verify** button), "Are you associated with a NxtWave product?", the product (only after Yes), then Password and Confirm password. |
| SU-02 | Verify button | Type `qa@example` in Email. Then add `.com`. | **Verify** is greyed out for `qa@example`. It becomes clickable for `qa@example.com`. |
| SU-03 | Send code | Type a new email. Click **Verify**. | A 6-box code area opens under the email. It shows "Code sent to ...", a **Confirm** button and "Resend in 60s" counting down. |
| SU-04 | Resend | Wait for the countdown to reach 0. Click **Resend code**. | A new code is sent and the countdown starts again from 60. Only the newest code works. |
| SU-05 | Too many codes | Ask for a code for the same email more than 5 times within one hour (use **Change** or refresh between tries). | Under the email: "Too many requests. Wait a few minutes and try again." No new code is sent. |
| SU-06 | Correct code | Enter the right 6-digit code. Click **Confirm**. | A green **✓ Verified** badge appears and the email box is locked (greyed out). A **Change** link appears under the badge. |
| SU-07 | Change email | After SU-06, click **Change**. | The badge disappears, the email box can be edited again and **Verify** is back. You need a new code to continue, even if you keep the same email. |
| SU-08 | Wrong code | Enter a wrong code, e.g. `000000`. Click **Confirm**. | Under the email: "That code is not correct. Check it and try again, or resend." Not verified. |
| SU-09 | Expired code | Request a code, wait more than 10 minutes, then enter it. | Under the email: "That code has expired. Resend to get a new one." |
| SU-10 | Too many attempts | Enter a wrong code 5 times. | Under the email: "Too many incorrect attempts. Request a new code to continue." The code boxes empty and **Resend code** can be clicked straight away. |
| SU-11 | Email already registered | Enter an email that already has an account. Click **Verify**. | Under the email field: "That email is already registered. Sign in instead." No code is sent. |
| SU-12 | Edit email while code is open | Click **Verify**, then change the email text before confirming. | The code area closes and **Verify** shows again. The old code cannot verify the new email. |
| SU-13 | Email toggle off | As Super Admin, turn off email verification for students in Application Settings. Open `/register` in a private window. | The **Verify** step is still shown and still required. |

## Sign-up: the rest of the form

| ID | Area | Steps | Expected result |
|---|---|---|---|
| SU-19 | Empty form | Open `/register` and do not type anything. | No error text anywhere on the page, and nothing under **Create account**. The button is greyed out. |
| SU-20 | Create account locked | Fill everything except email verification. | **Create account** is greyed out. There is no text under the button. |
| SU-21 | Error after leaving a field | Click into First name, leave it empty, and press Tab (or click another field). | "Enter your first name" appears under First name. Type a name, and the message goes away. Fields you have not visited show no error. |
| SU-29 | Other field errors | Leave each field after entering a wrong value: Last name empty, Email `qa@example`, Password `abc`, Confirm password different from Password. | Each field shows its own message under it when you leave it: "Enter your last name", "Enter a valid email", the password rule, "Passwords do not match". **Create account** stays greyed out until all are fixed and the email is verified. |
| SU-22 | Yes shows product | Choose **Yes**. | A "Select your product" dropdown appears with the active products. "General" is **not** in the list. |
| SU-23 | No hides product | Choose **Yes**, pick a product, then choose **No**. | The product dropdown disappears. |
| SU-24 | Sign up with Yes (NIAT) | Verify the email, fill names, choose **Yes**, pick a NIAT product, set the password `secret123` in both boxes. Click **Create account**. | The account is created and the "Complete your profile" popup opens with the NIAT product name at the top. |
| SU-25 | Sign up with Yes (Non NIAT) | As SU-24, but pick a Non NIAT product. | The account is created. The popup shows that product's name. |
| SU-26 | Sign up with No | As SU-24, but choose **No**. | The account is created. The popup shows "General". |
| SU-27 | Product turned off meanwhile | Open `/register`, choose Yes and pick a product. In another tab, as admin, turn that product off. Back on the form, click **Create account**. | Under the product: "This product is not open for sign-up. Choose another." The pick is cleared and the list reloads without it. |
| SU-28 | Password rules | Type `abc` as the password. | The hint lists what is missing. **Create account** stays greyed out until the password has 8+ characters with a letter and a number and both boxes match. |

## Profile completion (first login popup)

| ID | Area | Steps | Expected result |
|---|---|---|---|
| PC-01 | Popup cannot be closed | After any sign-up, try Esc, clicking outside, or the browser Back button. | The popup stays. The only other action is **Log out**. |
| PC-02 | NIAT fields | Sign up with a NIAT product (SU-24). | The popup asks for: Portal linked mobile number (+91), NIAT campus, Batch and NIAT ID (example `N25H05F9974`). |
| PC-03 | Non NIAT fields | Sign up with a Non NIAT product (SU-25). | Only the Portal linked mobile number is asked. |
| PC-04 | General fields | Sign up with **No** (SU-26). | Only the Portal linked mobile number is asked. |
| PC-05 | Mobile OTP | Enter a 10-digit mobile. Click **Send OTP**, enter the SMS code and click **Confirm code**. | The mobile shows **✓ Verified** and is locked. |
| PC-06 | Mobile OTP off | As Super Admin, turn off mobile verification for students. Open a new General account's popup. | No **Send OTP** step. Enter the mobile and click **Complete profile**, and it saves straight away. |
| PC-07 | Batch locked until campus | On a NIAT popup, look at Batch before choosing a campus. | Batch is greyed out with "Select a campus first". |
| PC-08 | Campus change clears batch | Pick a campus, then a batch, then a different campus. | The batch goes back to empty, and the list shows only the new campus's batches. |
| PC-09 | Only NIAT campuses | Open the campus list. | Only NIAT campuses are listed. |
| PC-10 | Duplicate mobile | Use a mobile number that another account already has. Click **Send OTP** (or **Complete profile** if OTP is off). | Under the mobile field: "That mobile number is already used by another account." |
| PC-11 | Duplicate NIAT ID | On a NIAT popup, enter a NIAT ID that another student already has. Click **Complete profile**. | Under NIAT ID: "That NIAT ID is already registered." |
| PC-12 | Complete NIAT | Fill a NIAT popup fully and click **Complete profile**. | The popup closes and the student dashboard opens. Profile (top-right menu) shows the product, campus, batch and NIAT ID. |
| PC-13 | Complete General | Fill a General popup and click **Complete profile**. | The popup closes and the student dashboard opens. |
| PC-14 | Log out from popup | Click **Log out** on the popup. Log in again with the same account. | The popup opens again, because the profile is still not complete. |

## Login after the profile is complete

| ID | Area | Steps | Expected result |
|---|---|---|---|
| LG-01 | No popup | Log out after PC-12. Log in again. | The student dashboard opens directly, with no popup. |
| LG-02 | No popup (General) | Log out after PC-13. Log in again. | The student dashboard opens directly, with no popup. |

## Admin: Product Management

| ID | Area | Steps | Expected result |
|---|---|---|---|
| PM-01 | Open page | As admin, go to General Management → **Product Management**. | A table of products with Name, Category, Active, All NIAT campuses and Profile verification. |
| PM-02 | No access | Log in as a custom role **without** Product Management. | The menu item is not shown, and opening `/admin/products` directly is blocked. |
| PM-03 | Create Non NIAT | Click create. Choose **Non NIAT**, name `QA Product`, turn on Active. Save. | The product appears in the table. In a private window, `/register` → **Yes** lists `QA Product`. |
| PM-04 | NIAT-only toggle | In the create form, choose **NIAT**, then **Non NIAT**. | "Associate all NIAT campuses" shows only for NIAT. |
| PM-05 | Duplicate name | Create a product with the same name as an existing one. | Error: "A product with this name already exists." |
| PM-06 | Turn off | Edit `QA Product` and turn Active off. Save. | It shows as off in the table and is gone from the `/register` dropdown. |
| PM-07 | Delete in use | Try to delete a product that has students. | Error: "This product has students. Turn it off instead of deleting." |
| PM-08 | Delete unused | Delete a product with no students. | It is removed from the table. |
| PM-09 | General is locked | Edit the **General** product. | Category and Active cannot be changed, and there is no delete button. |

## Admin: Student Management product filter

| ID | Area | Steps | Expected result |
|---|---|---|---|
| UF-01 | Product column | Open General Management → **Student Management**. | A **Product** column shows each student's product. |
| UF-02 | Filter | Pick a product in **Filter by product**. | Only students on that product are listed. Clearing the filter shows everyone again. |
| UF-03 | Export | With a product filter set, click Export. | The CSV contains only the students on that product. |
| UF-04 | Details | Click View details on a V2 student. | It shows the Product and "NxtWave student" (Yes/No). |

## Admin: hackathon visibility by product

| ID | Area | Steps | Expected result |
|---|---|---|---|
| HV-01 | Product section | Open a hackathon → Settings → **Visibility**. | "Which products can see this hackathon" appears above Universities and Batches, with the note "Campus and batch rules apply only to NIAT students." |
| HV-02 | Need one product | Untick **All products** and leave every product unticked. | Save is greyed out: "Select at least one product, or choose all products". |
| HV-03 | Only NIAT | Untick All products, tick only the NIAT product, and save. Log in as the General student (PC-13), then as the NIAT student (PC-12). | The General student does **not** see the hackathon. The NIAT student does. |
| HV-04 | Campus rule only for NIAT | Tick All products, but restrict Universities to one NIAT campus, and save. Log in as a Non NIAT student, then as a NIAT student at another campus. | The Non NIAT student sees it, because the campus rule does not apply to them. The NIAT student at another campus does not. |

## Phone view (375px wide)

| ID | Area | Steps | Expected result |
|---|---|---|---|
| MB-01 | Sign-up | In Chrome DevTools, turn on the device toolbar at 375 × 667. Go through SU-03 to SU-06. | No sideways scrolling. The Verify button, the 6 code boxes, the Verified badge and the Change link all fit and can be tapped. |
| MB-02 | Profile popup | At 375px, open the profile popup for a NIAT account. | All fields, **Complete profile** and **Log out** can be reached by scrolling. Nothing is cut off. |
| MB-03 | Admin pages | At 375px, open Product Management and Student Management. | The tables scroll sideways inside their box. Forms and dialogs fit the screen. |
