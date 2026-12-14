import * as migration_20261214_231511_initial from './20261214_231511_initial';

export const migrations = [
  {
    up: migration_20261214_231511_initial.up,
    down: migration_20261214_231511_initial.down,
    name: '20261214_231511_initial'
  },
];
