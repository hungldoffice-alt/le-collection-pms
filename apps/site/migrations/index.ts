import * as migration_20261214_231511_initial from './20261214_231511_initial';
import * as migration_20261215_064819_pms_sso from './20261215_064819_pms_sso';
import * as migration_20261226_190000_lodge_open from './20261226_190000_lodge_open';

export const migrations = [
  {
    up: migration_20261214_231511_initial.up,
    down: migration_20261214_231511_initial.down,
    name: '20261214_231511_initial',
  },
  {
    up: migration_20261215_064819_pms_sso.up,
    down: migration_20261215_064819_pms_sso.down,
    name: '20261215_064819_pms_sso'
  },
  {
    up: migration_20261226_190000_lodge_open.up,
    down: migration_20261226_190000_lodge_open.down,
    name: '20261226_190000_lodge_open',
  },
];
