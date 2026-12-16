# Custom

If your cards live somewhere Souzu doesn't connect to out of the box, a tracker plugin can bring them in. It's an npm package that tells Souzu how to read and write cards on that system.

## Use one

1. Install the package next to your config:

   ```sh
   souzu plugin add souzu-plugin-memory
   ```

   For an instance started with `--config`, pass the same flag. [Plugins](/extend/plugins#where-you-name-a-plugin) covers where the package lands.

2. Open **Tracker** from the gear menu and set **Kind** to **Another plugin**.
3. Enter the package name. A path to a built plugin folder works too: `~` stands for your home folder, and a relative path starts from the config's folder.
4. Fill in the fields the plugin asks for, and save.

A plugin runs inside Souzu with the same permissions, so install only plugins you trust. See [Security](/guide/advanced/security).

Switching works the same as for any tracker: the board has to be empty and no AI running. Run [`souzu doctor`](/reference/doctor) after installing to see whether the plugin loads.

## Write one

[Write a Tracker Plugin](/extend/tracker-plugin) walks through a full example.
