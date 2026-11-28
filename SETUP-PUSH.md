# Turn on iPhone notifications

Fit Tracker can nudge you if you have not logged food, if a planned workout is still open, or if a food streak is about to break. Nothing is sent until you allow it. This does not need a paid Firebase plan.

Do these steps once, in order.

## 1. Make the Web Push key

1. Open [Firebase Console](https://console.firebase.google.com/) and choose the project **shane-fitness-c1e81**.
2. Click the gear, then **Project settings**.
3. Open the **Cloud Messaging** tab.
4. Under **Web Push certificates**, click **Generate key pair** if there is not one already.
5. Copy the **Key pair** value. It is a long public key. It is not a password.
6. In the Fit Tracker code, open `index.html` and find `FIREBASE_VAPID_KEY`.
7. Paste the key between the quotes and save:

```js
const FIREBASE_VAPID_KEY = 'paste-the-key-here';
```

8. Commit that change and merge it, the same way other app updates are merged. Until this key is in the live app, the Notifications card says **Not set up yet**.

## 2. Make a service account key

1. In the same Firebase project, open **Project settings**, then the **Service accounts** tab.
2. Click **Generate new private key** and confirm. A JSON file downloads.
3. Keep that file private. Do not commit it and do not paste it into the app.

## 3. Add the GitHub secret

1. Open the Fit Tracker repo on GitHub.
2. Go to **Settings**, then **Secrets and variables**, then **Actions**.
3. Click **New repository secret**.
4. Name it exactly `FIREBASE_SERVICE_ACCOUNT`.
5. Open the downloaded JSON file in a text editor, select all of it, and paste it into the secret value.
6. Save the secret.

The scheduled job runs every 15 minutes. If this secret is missing, the job skips and sends nothing.

## 4. Publish the database rules

1. In Firebase Console, open **Firestore Database**, then **Rules**.
2. Replace the rules with the `firestore.rules` file from the repo.
3. Click **Publish**.

That file lets only the signed-in person read and write their own notification settings. GitHub Pages does not publish rules by itself.

## 5. Turn it on from the iPhone

1. On the iPhone, open the Fit Tracker site in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open Fit Tracker from that new icon, not from the Safari tab. The phone needs iOS 16.4 or newer.
4. Sign in with Google on the Progress page.
5. In **Notifications**, tap **Allow notifications** and accept the phone prompt.
6. Leave the three nudges on, or turn one off. The times start at 12:30 PM, 5:30 PM, and 8:00 PM Denver time. Change a time if you want a different hour.

## 6. Send a test

1. On GitHub, open **Actions**, then **Push nudges**.
2. Click **Run workflow**.
3. Turn **test** on and run it.

Every phone that tapped Allow gets one test. The normal nudges still wait for their times, and each one is sent at most once a day.
