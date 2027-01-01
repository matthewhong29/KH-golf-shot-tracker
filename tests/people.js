// The three golfers the tests and the browser checks play as, all made up: Gus, Nate and Leo. Their files (tests/people/) are what the
// page saves for anybody (README, "Data format"). The shots in them were really hit, because made-up ones don't scatter as real ones do.
'use strict';
const fs = require('fs');
const path = require('path');
const LIST = [['gus', 'Gus'], ['nate', 'Nate'], ['leo', 'Leo']].map(([id, name]) => ({ id, name }));
const IDS = LIST.map((p) => p.id), at = (id) => path.join(__dirname, 'people', id + '.json');
const text = (id) => fs.readFileSync(at(id), 'utf8'), file = (id) => JSON.parse(text(id));
module.exports = { LIST, IDS, at, text, file };
