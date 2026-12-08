// Metro caches this file's inlined .sql text; changing this file forces it to re-read them.
// cache-bust: 0006 source transfers + privacy
// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_redundant_moondragon.sql';
import m0001 from './0001_lying_ultimates.sql';
import m0002 from './0002_categories_streams.sql';
import m0003 from './0003_heavy_abomination.sql';
import m0004 from './0004_app_settings.sql';
import m0005 from './0005_card_style.sql';
import m0006 from './0006_source_transfers_privacy.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006
    }
  }
  