<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.png">
    <img alt="Hotel Tier List" src="docs/banner-light.png">
  </picture>
</h1>

Rank the hotels you know in tiers from **World Class** to **Avoid**, or in tiers you define yourself. The list starts empty: you add your own hotels, then drag them where they belong.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="The app on a computer, where a hotel is being dragged into tier S, and on a phone, where the same hotel is being rated" src="docs/screenshot.png">
</picture>

_The hotels shown are made up._

## Features

- **Drag and drop** hotels between tiers, tap them, or use the number keys
- **Your own tiers**: change names, colors, order and number, separately for each list
- **Several lists**, for example one per city or trip, each with its own title
- **Dark mode**, following your system or set by hand
- **Quick rate** walks you through everything that is still unrated
- **Bulk add**: paste a list of names, one per line
- **Your own logos**: drop image files on hotels, or drop a whole batch at once
- **Been there or not**: rated hotels you haven't experienced yourself get a dashed card
- **Notes, locations, search and filters**
- **Export** as a PNG image or as text
- **Backup** to a JSON file and back
- **Undo** for changes, including deletions, until you reload the page
- Works on phones, with touch and with a keyboard

## Getting started

Download the repository and open `index.html` in a browser. There is no build step and nothing to install.

To put it online with GitHub Pages:

1. Open **Settings → Pages** in your repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select `main` and `/ (root)`, then save.

## How to use it

1. **Add hotels.** Click **Add hotels** and enter one name per line. The location is optional and applies to all names you add in that step. New hotels land in the **Unrated** tray at the bottom.
2. **Rate them.** Drag a hotel into a tier, or tap it and pick one. On a phone, press and hold before dragging. **Quick rate** shows you all unrated hotels one after another.
3. **Say if you have been there.** Choose **Stayed there**, **Visited** or **Want to go**. Without **Stayed there** or **Visited**, a rated hotel gets a dashed card, so first-hand ratings stand out from hearsay.
4. **Add logos.** Drop an image file on a hotel, or tap the hotel and choose one. Images dropped anywhere else go to the hotel named like the file, and a new hotel is added if there is none. On a phone, use **More → Add logos**.
5. **Fine-tune.** Drag hotels within a tier to change their order. Tap a hotel to add a note, edit it or delete it.
6. **Change the tiers.** Under **More → Edit tiers** you can rename, recolor, reorder, add and delete tiers. Hotels in a deleted tier become unrated.
7. **Use several lists.** Click the title to switch lists, create a new one, or rename or delete the current one.
8. **Share or save.** Under **More** you can export the open list as an image or text, and save a backup of all lists.

## Your data

Everything stays in your browser's local storage, including logos, which are scaled down to save space. There is no account, no server and no tracking, and the font is bundled, so the page makes no third-party requests.

This also means your lists do not follow you to other devices, and clearing your browser data deletes them. Use **More → Save backup** and **More → Load backup** to keep or move them. A backup holds all lists. Loading one adds its lists to yours, and replaces lists that exist in both.

**Safari on iPhone, iPad and Mac:** Safari can delete the stored data of a website you have not used for seven days of browsing. Save a backup regularly if you use Safari.

## Make it yours

Tiers can be changed in the app. The standard tiers for new lists are at the top of [`app.js`](app.js):

```js
{ id: 'S+', label: 'S+', name: 'World Class', color: '#0f6e63', text: 'The best of the best' },
```

Leave `id` alone, because it is stored with each rating. The colors for light and dark mode are at the top of [`style.css`](style.css).

## Files

| File         | Purpose                          |
| ------------ | -------------------------------- |
| `index.html` | Page structure                   |
| `style.css`  | Design                           |
| `app.js`     | All logic, in plain JavaScript   |
| `fonts/`     | The Figtree font and its license |

## Trademarks

This project ships without hotel names, logos or other brand assets and is not affiliated with any hotel or hotel operator. Names and logos you add never leave your browser unless you export them. Logos usually belong to the hotel, so check whether you may use them before you publish an exported image.

## License

The code is released under the [MIT License](LICENSE). The Figtree font in `fonts/` is licensed separately under the SIL Open Font License 1.1.
