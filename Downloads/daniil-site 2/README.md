# Daniil Murashov: lesson website

## Run it
1. Install Node.js 22.13 or newer (https://nodejs.org).
2. Open a terminal in this folder and run `npm start` (no `npm install` needed).
3. Open http://localhost:3000/setup and create your teacher account. Do this first.

`npm test` runs the end-to-end checks on a temporary database.

## First 10 minutes
1. Schedule: add your weekly hours (Irish time).
2. Settings: check the YouTube link, add your permanent Google Meet link, Revolut tag, IBAN, contact email.
3. Settings: read "About me" and correct anything. Your photo is in `public/assets/portrait.webp`; replace that file to change it (keep it square).
4. Open a private window, sign up as a test student and try booking and paying.

## How it works
- Each student gets one free trial per language. After that a lesson costs one credit.
- Payments: the student gets a reference, sends Revolut or a bank transfer, you press "Money received".
- "Depends on the person": on a student's page set their own price, allow pay-later, or add credits by hand.
- Cancel 24h+ ahead: credit returns. Later: you decide on HQ.
- After a lesson press "Done" (this gives XP, streaks and allows a review).
- Debates: pick players and sides, then record winner, feedback and a recording link. Ratings are Elo.

## Your data
Everything is in `data/site.db`. Copy that folder to back it up. Do not share it.

## Not included yet
- Automatic emails and reminders (needs an email service). Students can add lessons to their calendar, with a 1-hour alarm.
- A new Meet link per booking (needs Google Calendar API setup). One permanent room is used.
- Putting it online (hosting, HTTPS, Secure cookies, backups). Do this before real students use it.
