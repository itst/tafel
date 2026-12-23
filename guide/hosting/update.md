# Update to a new release

1. Download the new `tafel-server-<version>.tar.gz` from the [latest release](https://github.com/itst/tafel/releases/latest).
2. Unpack it over the old installation:

   ```sh
   sudo tar -xzf tafel-server-v1.10.0.tar.gz -C /opt
   ```

3. Restart the relay:

   ```sh
   sudo systemctl restart tafel
   ```

Boards and settings are not touched: they live in `DATA_DIR` and `/etc/tafel.env`, outside `/opt/tafel`.

Pages that are open notice the new version and offer a reload. People on a board during the restart reconnect by themselves; their changes are kept in their browsers meanwhile.

Read the release notes before you update.
