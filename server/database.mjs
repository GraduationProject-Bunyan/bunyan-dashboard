function assertSuccess(result) {
  if (result.error) throw new Error('Database operation failed: ' + (result.error.code || 'unknown'));
  return result.data;
}

export function createDatabase(client) {
  return {
    prepare(sql) {
      return statement([]);
      function statement(parameters) {
        return {
          bind: (...values) => statement(values),
          async first() {
            if (sql !== 'SELECT revision, data FROM dashboard WHERE id = 1') throw new Error('Unsupported database query');
            return assertSuccess(await client.from('bunyan_dashboard').select('revision,data').eq('id', 1).maybeSingle());
          },
          async run() {
            if (sql === 'INSERT OR IGNORE INTO dashboard (id, revision, data) VALUES (1, 0, ?)') {
              assertSuccess(await client.from('bunyan_dashboard').upsert({
                id: 1, revision: 0, data: parameters[0],
              }, { onConflict: 'id', ignoreDuplicates: true }));
              return { meta: { changes: 0 } };
            }
            if (sql === 'UPDATE dashboard SET revision = revision + 1, data = ? WHERE id = 1 AND revision = ?') {
              const result = assertSuccess(await client.from('bunyan_dashboard')
                .update({ data: parameters[0], revision: parameters[1] + 1 })
                .eq('id', 1).eq('revision', parameters[1]).select('id'));
              return { meta: { changes: result.length } };
            }
            throw new Error('Unsupported database mutation');
          },
        };
      }
    },
  };
}
