'use strict'

// Sonorus is released under the MIT License. The text lies in LICENSE at the
// repository root, where GitHub reads it, and package.json declares it by its
// SPDX identifier.

const test   = require('node:test')
const assert = require('node:assert/strict')
const fs     = require('fs')
const path   = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8')

test('LICENSE holds the MIT License of the Sonorus authors', () => {
  const text = read('LICENSE')
  assert.match(text, /^MIT License\n/)
  assert.match(text, /^Copyright \(c\) 2026 The Sonorus authors$/m)
  assert.match(text, /Permission is hereby granted, free of charge, to any person obtaining a copy/)
  assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/)
})

test('package.json declares the MIT License', () => {
  assert.equal(JSON.parse(read('package.json')).license, 'MIT')
})

test('README and the contributing guides name the licence', () => {
  assert.match(read('README.md'), /\[MIT License\]\(LICENSE\)/)
  for (const file of [['CONTRIBUTING.md'], ['docs', 'introduction', 'contributing.md']]) {
    assert.match(read(...file), /under the MIT License/, `${file.join('/')} must say contributions are MIT`)
  }
})
