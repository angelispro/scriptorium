# Scriptorium

A journal reader for Foundry 13 and dnd5e. It replaces Monk's Enhanced Journal.

- **The reader.** Every journal opens as one book on its board, on paper that follows the style picked in Lorekeeper (Norse, Gothic, Lich or Scholar), or the one you choose. The left page has search, the journal's pages and every journal by folder. Open journals are carved tabs at the edge, bookmarks are ribbons over the top. Players read in it too; the reader does not show them GM secrets (see What players can read, below). Text, picture, video and PDF pages read in the book; a system's own page (a dnd5e class or spell list) shows its text, with a link to Foundry's viewer for the rest.
- **Person, place and quest pages.** New page offers Page, Person, Place or shop, Quest, Encounter and Party loot. A person has a portrait, who they are, attitude, faction and crest, facts, who they know and notes. A place has its stock, its keeper and a link to an Angel's Emporium shop. A quest has its giver, state, objectives (tick them in the reader; mark one hidden to keep it from the players) and reward. Every card field is plain lines, so you write whatever you like.
- **Shops that sell.** On a place page, each line has Buy: a slip opens under it with how many, the cost and whose purse; Buy it pays from the hero's coin (with change), puts the thing on their sheet and counts the stock down, with a line in chat. Drag items onto the stock list to sell them at their own price. A line typed without a link gives the world's item of that name, else the game system's (Rope comes with its weight); a name nobody has gives a plain thing with the price paid. No GM step, but the purchase runs on the active GM's client, so a GM has to be on.
- **Encounter pages.** Foes with their numbers and the difficulty for your party (dnd5e's 2024 budgets), Place on scene (click the map, they land hidden), Start the fight (they join the tracker and roll initiative), checks that post a roll button to chat, and loot to the Party Stash or to a hero. Drag creatures and items onto the editor's lists.
- **Players edit their own pages.** A player who owns a page gets Edit in the reader, which opens its text. The GM's **Let players edit** switch (bottom left of any journal) lets every player edit the text of that journal's pages. They cannot delete or rename the journal, or change who sees it. Foundry 13 has no level that lets a player edit a page but not delete it (both need owner of the page), so here is exactly what holds for page deletes: the reader and Foundry's windows refuse a player's delete on their own screen, and if a player deletes an opened page anyway (from a macro or the console), the GM's screen puts it back at once, with the same id, and tells the GM. That needs a GM logged in. Pages that hold a GM secret block stay read-only for them (a player editing a page would see its whole text), and if you later write a secret into an open page, it goes back to read-only by itself. Shop (place) and encounter pages stay read-only for them too: their prices, stock and foes are page data a page's owner could rewrite from the console. A shop page a player owns another way (shared by hand) will not sell, and the GM is told why and to make it read-only for players. Pressing the switch again puts the journal's old sharing back.
- **Party loot.** A Party loot page (made once in a journal named Party, in the hero folder or anywhere, when there is a Party Stash and that journal exists) shows the stash as it is: each thing, how many, who put it in, and the coin. Open the stash for Take and Put in; the GM's **Add from text** opens Angel's Emporium's import window aimed at the stash (type or paste things, check what each matched, and they go in), and Share it out opens Party Stash's share. The page's own text is the party's notes.
- **Handouts.** Press **Give** on any text or picture page to hand it to the party or to one hero. It opens whole on their screens, on one large sheet, and stays in their hero's book under Handouts. Press the name again to take it back. [How to prepare, give and make handouts, with an AI if you like](docs/handouts.md) has ready prompts to copy and a spoiler check.
- **The quest log.** The tab at the bottom of the edge, and the Quest log button in the Journal sidebar: every quest, open first. Players see only the ones they can see, without hidden objectives.
- **Each hero's own book.** Each player's journal in the hero folder (Player's Journal unless you change it) opens as their book, with their glyph on the cover. Inside: their notes (the player and the GM both write), the handouts you gave them and, with Lorekeeper, the people the party has learned about. A player can share a note of their own with the party; it then shows in every hero's book under Shared by the party. A page you hide from the player in their book stays hidden: they can't share it or change who sees it. A hero with no journal gets one, once, in the hero folder (made if missing). Each book can have its own binding (Gilt rays, Burn Book, Bog-soaked, Star stone, The lamp, Sorrow Knight, Obsidian, The serpent, Dragon scale, Marble and laurel, Abalone, Pewter and rope), chosen by its owner at the foot of the left leaf.

## Install
1. On Foundry's setup screen, open **Add-on Modules**, press **Install Module**, and paste this into **Manifest URL**:
   `https://github.com/angelispro/scriptorium/releases/latest/download/module.json`
2. Launch your world, open **Manage Modules**, turn on Scriptorium, and save. It needs Foundry 13 and dnd5e 5.0 or later (checked on 5.3).

Optional partners: Lorekeeper (paper follows its style, dossiers), Party Stash and Item Piles (the Party loot page, loot from encounters), Angel's Emporium (Add from text, shops). Scriptorium works without any of them.

## First use
1. The first time a GM loads the world, Scriptorium asks two questions before it changes anything: open journals in its reader, and make each hero a book. Closing that window is not an answer; it asks again next load. Saying yes to the reader offers a reload so every screen picks it up. A world that already used Scriptorium is not asked and keeps what it had.
2. Open any journal: it opens in the reader. The Journal sidebar also has **Reader** and **Quest log** buttons.
3. Press **New page** (bottom left) to add a person, place or shop, quest or encounter.
4. A journal you want players to write in: press **Let players edit** at the bottom left.
5. A journal that should stay in Foundry's own window (another module draws into it, say): press **Keep in Foundry's window** (the window button at the bottom left, GM only). To bring it back to the reader, use **Configure Sheet** in that window and pick Scriptorium reader. To find such journals: a few seconds after you load as GM, one note names the modules (and the game system) that add to Foundry's journal window, whose additions do not show in the reader. It shows once, and again only when that list changes; the same list stays under **Which journals open in the reader** in Scriptorium's settings.
6. Each player's own journal in the hero folder opens as their hero's book.
7. To hand something out: open a text or picture page, press **Give** at the bottom left, look at it with **See it as they will**, then press **The party** or a hero's name.

## Settings
Which journals open in the reader (every journal, or only ones you set to it), players read in it too, paper, journals left in Foundry's own window (by module: Lorekeeper, Angel's Emporium and Simple Calendar by default, so their pages keep working; any other single journal with Keep in Foundry's window), hero books, make a book for a hero who has none, and the hero folder.

## Beside Monk's Enhanced Journal
Both can be on. While both are on, journals open in Scriptorium, not Monk's.

Card data lives in the page's flags; the page itself stays an ordinary text page, so its notes still read without this module.

## What players can read
Foundry sends every journal, page, flag and world setting to every player's browser, even ones they cannot open, so a player who types code into the browser console can read them. Since 0.14.0 a card's GM note, its Lorekeeper dossier link and its hidden objectives are not kept in the page. They live in the GM vault: a file with a random name in the world's kit-vault folder, which only a Gamemaster's screen reads or writes. Players cannot browse the server's files, so they cannot find it.
- The first time a GM loads 0.14.0, the active GM's screen moves the GM notes and hidden objectives already in your pages into the vault. It writes the vault and reads it back before it takes anything out of a page, so nothing is lost.
- The vault needs a Gamemaster allowed to upload and browse files (the default). Without that, Scriptorium keeps them in the page as before and tells the GM once.
- A page a player owns by name (or whose journal they own by name) keeps its GM note and hidden objectives in the page: that player reads them, and Foundry has no place only one player can read, so another player could read them from the console too.
- A handout you have not given yet is in every player's browser too, like any hidden journal. Giving it only lets their screen show it.
- Foundry's own secret blocks in a page's text are still in the page, as in any Foundry world. Keep real secrets out of pages players can open, or in a card's GM note.
- The vault belongs to the world, not the page: a page copied, exported or put in a compendium does not take its GM note with it.

## Beta, help and license

Runs on Foundry 13, dnd5e 5.0 or later. On Foundry 14 it opens and its main windows work, but it has not been fully checked there.

This is a public beta: back up your world before you install it. Scriptorium was built with a lot of help from an AI assistant, code and words both. Report a problem on the repository's Issues page with your Foundry and dnd5e versions and any red lines from the console (F12).

Code under the MIT license (see LICENSE); the bundled fonts are under the SIL Open Font License (assets/fonts/OFL.txt). Scriptorium is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
