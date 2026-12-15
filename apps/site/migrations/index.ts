import * as migration_20261214_231511_initial from './20261214_231511_initial';
import * as migration_20261215_064819_pms_sso from './20261215_064819_pms_sso';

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
];
