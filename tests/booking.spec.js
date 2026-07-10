import { test, expect } from '@playwright/test';

test('Search Mandarin Oriental KLCC for today to tomorrow', async ({ page }) => {
  // Step 1: build the date labels the way booking.com's calendar renders
  // them, e.g. "Friday, July 10" — so this works on whatever day it's run,
  // not just today's actual date.
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);

  const dateOptions = { weekday: 'long', month: 'long', day: 'numeric' };
  const checkInLabel = today.toLocaleDateString('en-US', dateOptions);     // e.g. "Friday, July 10"
  const checkOutLabel = tomorrow.toLocaleDateString('en-US', dateOptions); // e.g. "Saturday, July 11"

  // Step 2: go to booking.com
  await page.goto('https://www.booking.com/');

  // Step 3: dismiss the sign-in promo popup if it appears (wrapped so the
  // test doesn't fail if it happens not to show up this time)
  try {
    await page.getByRole('button', { name: 'Dismiss sign-in info.' }).click({ timeout: 5000 });
  } catch {
    // popup didn't appear — safe to continue
  }

  // Step 4: type the hotel name into the destination search box.
  // NOTE: .fill() sets the value instantly and does NOT reliably trigger
  // booking.com's live-search suggestions (confirmed via a failed run where
  // the box silently reverted to a stale/previous destination). Typing with
  // real keystrokes via pressSequentially fires the same events a real user
  // would, so the suggestions dropdown actually updates.
  const destinationInput = page.getByRole('combobox', { name: 'Where are you going?' });
  await destinationInput.click();
  await destinationInput.fill(''); // clear any pre-filled/previous destination first
  await destinationInput.pressSequentially('mandarin oriental KLCC', { delay: 50 });

  // Step 5: wait for the autocomplete suggestions to appear, then pick the
  // suggestion that actually matches the hotel name — NOT just "the first
  // option", since the first option can be an unrelated recent/pinned
  // destination if the dropdown hasn't updated yet.
  const suggestionsList = page.getByRole('listbox');
  await expect(suggestionsList).toBeVisible({ timeout: 10000 });
  const matchingSuggestion = suggestionsList.getByRole('option', { name: /mandarin oriental/i }).first();
  await expect(matchingSuggestion).toBeVisible({ timeout: 10000 });
  await matchingSuggestion.click();

  // Sanity check: confirm the box now actually shows the hotel we selected,
  // not a leftover destination — this would have caught the original bug.
  await expect(destinationInput).toHaveValue(/mandarin oriental/i);

  // Make sure the destination suggestions dropdown has fully closed before
  // moving on — a leftover overlay from it can otherwise intercept the
  // click meant for the date picker button just below it.
  await page.keyboard.press('Escape');
  await expect(suggestionsList).toBeHidden({ timeout: 5000 }).catch(() => {});

  // Step 6: open the date picker, then wait for the calendar panel itself
  // to render before trying to interact with it. Switched from a testid
  // locator to a role-based one — the testid didn't reliably open the
  // calendar (confirmed via a failed run where the button never entered
  // its active/open state after the click).
  try {
    const dateTrigger = page.getByRole('button', { name: /check-in date.*check-out date/i });
    await dateTrigger.click();

    // If the calendar didn't render within 3s (e.g. the first click only
    // dismissed a leftover overlay rather than opening it), try once more
    // with a forced click before giving up.
    const calendarAppeared = await expect(page.getByRole('grid').first())
      .toBeVisible({ timeout: 3000 })
      .then(() => true)
      .catch(() => false);

    if (!calendarAppeared) {
      await dateTrigger.click({ force: true });
    }

    await expect(page.getByRole('grid').first()).toBeVisible({ timeout: 10000 });

    // Step 7: select check-in (today) then check-out (tomorrow)
    // Booking.com's calendar cells use a partial/prefix match on this label
    // (e.g. "Friday, July 10," continues with a year), so we match on a
    // regex starting with the label rather than requiring an exact string.
    await page.getByRole('checkbox', { name: new RegExp(`^${checkInLabel}`) }).click({ timeout: 10000 });
    await page.getByRole('checkbox', { name: new RegExp(`^${checkOutLabel}`) }).click({ timeout: 10000 });
  } catch (err) {
    // Capture a screenshot so we can see exactly what was on screen at the
    // moment of failure, rather than guessing from a timeout message alone.
    await page.screenshot({ path: 'debug-calendar-state.png', fullPage: true });
    throw err;
  }

  // Step 8: submit the search
  await page.getByRole('button', { name: 'Search' }).click();

  // Step 9: verify we reached results for the right hotel and dates
  await expect(page).toHaveURL(/checkin=.*checkout=/i, { timeout: 15000 });
  await expect(page.getByText(/Mandarin Oriental/i).first()).toBeVisible();
});