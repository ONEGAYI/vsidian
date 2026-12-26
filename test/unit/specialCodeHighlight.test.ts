import { describe, expect, it } from 'vitest'
import { highlightCodeRanges } from '../../src/webview/codeHighlight'

function classesAt(id: string, code: string, word: string): string[] {
  const from = code.indexOf(word)
  expect(from).toBeGreaterThanOrEqual(0)
  return highlightCodeRanges(id, code).filter((r) => r.from <= from && r.to >= from + word.length).flatMap((r) => r.cls.split(' '))
}

describe('Shell lexical boundaries', () => {
  it.each([
    ['sudo -u alice ./deploy.sh', 'alice', './deploy.sh'],
    ['sudo --user=root -n pnpm install', 'root', 'pnpm'],
    ['env -u ROOT git status', 'ROOT', 'git'],
    ['exec -a alias-name my-cli', 'alias-name', 'my-cli'],
    ['command -p ls -l', '-p', 'ls'],
    ['sudo -n env MODE=dev if.sh', 'dev', 'if.sh'],
  ])('distinguishes wrapper arguments from the command in %s', (code, argument, command) => {
    expect(classesAt('shell', code, argument)).not.toContain('tok-function')
    expect(classesAt('shell', code, command)).toContain('tok-function')
  })

  it('recognizes append assignments before a command', () => {
    const code = 'PATH+=:/opt/bin ./run.sh'
    expect(classesAt('shell', code, 'PATH')).toContain('tok-definition')
    expect(classesAt('shell', code, '+=')).toContain('tok-operator')
    expect(classesAt('shell', code, './run.sh')).toContain('tok-function')
  })

  it('suspends command detection in arithmetic and resumes in the loop body', () => {
    const code = 'for ((i=0; i<(n+1); i++)); do echo "$i"; done'
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['echo'])
  })

  it('keeps Bash array elements out of command positions across lines', () => {
    const code = 'tools=(git\n  pnpm ./run.sh)\ntools+=(ls)\nprintf "%s" "${tools[@]}"'
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['printf'])
  })

  it('restores the surrounding word after nested process substitutions', () => {
    const code = 'tee >(grep x <(cat source) pattern) logfile | gzip'
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['tee', 'grep', 'cat', 'gzip'])
  })

  it('distinguishes case patterns from pipelines in the branch body', () => {
    const code = 'case "$1" in\n  start|stop) ./run.sh | tee log ;;\n  (status|info) show ;;\nesac\nafter'
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['./run.sh', 'tee', 'show', 'after'])
    for (const word of ['case', 'in', 'esac']) expect(classesAt('shell', code, word)).toContain('tok-keyword')
  })

  it('keeps nested globs and parenthesized keyword patterns inside the pattern list', () => {
    const code = 'case "$1" in @(up|down)|other) move ;; (esac|done|quit) finish ;; esac'
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['move', 'finish'])
  })

  it('restores enclosing case and process substitution after nested branches', () => {
    const code = [
      'tee >(case in in',
      '  a|b) case "$2" in "c)"|d) inner ;; esac ;;&',
      '  x|y) outer ;&',
      '  *) fallback',
      'esac) logfile | gzip',
    ].join('\n')
    const commands = highlightCodeRanges('shell', code).filter(t => t.cls.includes('tok-function'))
    expect(commands.map(t => code.slice(t.from, t.to))).toEqual(['tee', 'inner', 'outer', 'fallback', 'gzip'])
  })

  it('uses the command position for an expansion and treats in as contextual', () => {
    const code = '$RUN arg1; $(which tool) arg2; echo in\nfor x in files; do echo "$x"; done'
    for (const word of ['arg1', 'arg2', 'in']) expect(classesAt('shell', code, word)).toEqual([])
    const keywords = highlightCodeRanges('shell', code).filter(t => t.cls === 'tok-keyword')
    expect(keywords.map(t => code.slice(t.from, t.to))).toEqual(['for', 'in', 'do', 'done'])
  })

  it.each([
    ['EOF', 'EOF'],
    ["'EOF'", 'EOF'],
    ['E"OF"', 'EOF'],
    ['"E"\'O\'F', 'EOF'],
    ['E\\OF', 'EOF'],
    ['"E O"F', 'E OF'],
    ['"E\\O"F', 'E\\OF'],
    ["''", ''],
  ])('reads the whole heredoc delimiter %s before resuming command highlighting', (word, end) => {
    const code = ['cat <<' + word, 'body', end, 'echo "$HOME" # note'].join('\n')
    expect(classesAt('shell', code, 'body')).toContain('tok-string2')
    expect(classesAt('shell', code, 'echo')).toContain('tok-function')
    expect(classesAt('shell', code, '$HOME')).toContain('tok-variableName2')
    expect(classesAt('shell', code, '# note')).toContain('tok-comment')
  })

  it('starts heredoc bodies on the following line and respects tab-stripped terminators', () => {
    const code = "cat <<-'END' | grep item\n\techo $var\n\tEND\ngit status"
    for (const word of ['grep', 'git']) expect(classesAt('shell', code, word)).toContain('tok-function')
    expect(classesAt('shell', code, 'echo $var')).toContain('tok-string2')
  })

  it('highlights command positions without treating arguments or assignment values as commands', () => {
    const code = 'MODE=debug ./run.sh git && my-tool --dry-run|python3 -V; printf "%s" "$MODE"'
    for (const word of ['./run.sh', 'my-tool', 'python3', 'printf']) {
      expect(classesAt('shell', code, word), word).toContain('tok-function')
    }
    for (const word of ['debug', 'git', 'dry-run']) expect(classesAt('shell', code, word)).not.toContain('tok-function')
    expect(classesAt('shell', code, 'MODE')).toContain('tok-variableName2')
    expect(classesAt('shell', code, '&&')).toContain('tok-operator')
  })

  it('respects quoting, expansions and comment boundaries', () => {
    const code = 'echo \'$literal # text\' "${name:-guest}" foo#bar \\#escaped # comment\nresult=$(pwd)'
    expect(classesAt('shell', code, '$literal # text')).toContain('tok-string')
    expect(classesAt('shell', code, '${name:-guest}')).toContain('tok-variableName2')
    for (const word of ['#bar', '#escaped']) expect(classesAt('shell', code, word)).not.toContain('tok-comment')
    expect(classesAt('shell', code, '# comment')).toContain('tok-comment')
    expect(classesAt('shell', code, '$(pwd)')).toContain('tok-string2')
  })

  it('skips a prompt and leading redirection targets, and keeps keywords in arguments literal', () => {
    const code = '$ 2> errors.log FORMAT=text my-cli echo if || >"out.log" fallback'
    expect(classesAt('shell', code, '$')).toContain('tok-meta')
    for (const word of ['my-cli', 'fallback']) expect(classesAt('shell', code, word)).toContain('tok-function')
    for (const word of ['errors.log', 'echo', 'if']) expect(classesAt('shell', code, word)).toEqual([])
  })

  it('keeps continued arguments and heredoc contents out of command detection', () => {
    const code = ['git add \\', '  path', 'cat <<EOF', 'echo "$literal" | grep', 'EOF', 'custom-command'].join('\n')
    expect(classesAt('shell', code, 'path')).not.toContain('tok-function')
    expect(classesAt('shell', code, 'echo "$literal" | grep')).toContain('tok-string2')
    expect(classesAt('shell', code, 'custom-command')).toContain('tok-function')
  })
})

describe('SPICE lexical boundaries (#390)', () => {
  it('keeps control variables, netlist comments and quoted paths distinct', () => {
    const code = '.CONTROL\nwrite $inputdir/out.raw v(out)\nlet x = $&gain * 2\n.endc\nR2 in out 10k $ resistor\n.include "models;//$.lib"\n; semicolon\n// double slash'
    for (const variable of ['$inputdir', '$&gain']) expect(classesAt('spice', code, variable)).toContain('tok-variableName')
    for (const comment of ['$ resistor', '; semicolon', '// double slash']) expect(classesAt('spice', code, comment)).toContain('tok-comment')
    expect(classesAt('spice', code, '"models;//$.lib"')).toContain('tok-string')
    expect(classesAt('spice', code, '* 2')).not.toContain('tok-comment')
  })
  it('does not assume a fenced first line is a title and recovers an unterminated quote', () => {
    const code = 'R1 in out 10k\n.param x="unfinished\nC1 out 0 1u\n.model NM NMOS (VTO=.7)\n.subckt amp in out\n.ends amp'
    for (const word of ['R1', 'C1']) expect(classesAt('spice', code, word)).toContain('tok-definition')
    for (const word of ['.model', '.subckt', '.ends']) expect(classesAt('spice', code, word)).toContain('tok-keyword')
    expect(classesAt('spice', code, '.7')).toContain('tok-number')
  })
})


describe('GNU Makefile lexical boundaries (#390)', () => {
  it('does not turn assignment semicolons into recipes or suppress make comments', () => {
    const code = 'CMD = echo one; echo "a# make comment"\nall: main.o; @echo "# recipe string" # recipe comment\nall: MODE = one; two "b# target variable comment"'
    expect(classesAt('makefile', code, '# make comment"')).toContain('tok-comment')
    expect(classesAt('makefile', code, '# target variable comment"')).toContain('tok-comment')
    expect(classesAt('makefile', code, '# recipe string')).toContain('tok-string')
    expect(classesAt('makefile', code, '# recipe comment')).toContain('tok-comment')
  })

  it('distinguishes all common assignment forms from rules, and directive names used as values', () => {
    const code = ['A = one', 'B := two', 'C ::= three', 'D :::= four', 'E ?= five', 'F += six', 'G != command', 'FLAGS = include', 'override export MODE := release'].join('\n')
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'FLAGS', 'MODE']) {
      expect(classesAt('makefile', code, name), name).toContain('tok-variableName')
      expect(classesAt('makefile', code, name)).not.toContain('tok-definition')
    }
    expect(classesAt('makefile', code, 'include')).not.toContain('tok-keyword')
    for (const word of ['override', 'export']) expect(classesAt('makefile', code, word)).toContain('tok-keyword')
  })

  it('keeps hash inside references, escaped hashes and recipe quotes out of comments', () => {
    const code = 'HASH = \\#value # make comment\nNESTED = ${outer$(inner#name)}\nall:\n\t@echo "# quoted" plain#word # shell comment\n\tprintf \'%s\' $$HOME'
    expect(classesAt('makefile', code, '#value')).not.toContain('tok-comment')
    expect(classesAt('makefile', code, '# make comment')).toContain('tok-comment')
    expect(classesAt('makefile', code, '${outer$(inner#name)}')).toContain('tok-variableName')
    expect(classesAt('makefile', code, '# quoted')).toContain('tok-string')
    expect(classesAt('makefile', code, '#word')).not.toContain('tok-comment')
    expect(classesAt('makefile', code, '# shell comment')).toContain('tok-comment')
    expect(classesAt('makefile', code, '$$')).toContain('tok-variableName')
  })
  it('continues escaped make comments and nested references across lines', () => {
    const code = '# comment \\\ncontinued\nVALUE = $(call outer,\\\n ${INNER#literal})\ninclude config.mk\nall: ; @echo "# inline recipe" # shell'
    expect(classesAt('makefile', code, 'continued')).toContain('tok-comment')
    expect(classesAt('makefile', code, '${INNER#literal})')).toContain('tok-variableName')
    expect(classesAt('makefile', code, 'include')).toContain('tok-keyword')
    expect(classesAt('makefile', code, '# inline recipe')).toContain('tok-string')
    expect(classesAt('makefile', code, '# shell')).toContain('tok-comment')
  })
})


describe('GraphQL lexical boundaries (#390)', () => {
  it('handles escaped triple quotes and comment delimiters in block descriptions', () => {
    const code = '"""description\n# string, not comment\nembedded \\""" triple\nstill text\n"""\ntype Chip { voltage: Float }\n# real comment'
    for (const word of ['# string, not comment', 'still text']) expect(classesAt('graphql', code, word)).toContain('tok-string')
    expect(classesAt('graphql', code, 'type')).toContain('tok-keyword')
    expect(classesAt('graphql', code, '# real comment')).toContain('tok-comment')
  })
  it('covers operations, SDL, escaped strings and signed exponent numbers', () => {
    const code = 'mutation Set { set(value: -1.2e+3, name: "a \\"quote\\" # text") }\nsubscription Changed { chip { id } }\ninterface Node { id: ID! }\nenum Status { READY }\nunion Result = Chip | Error\nextend type Chip { active: Boolean }\ndirective @auth on FIELD_DEFINITION\nschema { query: Query }'
    for (const word of ['mutation', 'subscription', 'interface', 'enum', 'union', 'extend', 'directive', 'schema']) expect(classesAt('graphql', code, word)).toContain('tok-keyword')
    expect(classesAt('graphql', code, '-1.2e+3')).toContain('tok-number')
    expect(classesAt('graphql', code, '# text')).toContain('tok-string')
  })
  it('recovers ordinary unterminated strings at newline, but retains unfinished block strings', () => {
    expect(classesAt('graphql', '"unfinished\nquery Next { id }', 'query')).toContain('tok-keyword')
    expect(classesAt('graphql', '"""unfinished\n# inside', '# inside')).toContain('tok-string')
  })
})


describe('PHP tagged/plain selection (#390)', () => {
  it('parses tagged PHP, short echo and mixed HTML with the template parser', () => {
    const code = '<section class="chip"><?php $name = "chip"; echo $name; ?><b><?= $name ?></b></section>'
    expect(classesAt('php', code, 'section')).toContain('tok-typeName')
    expect(classesAt('php', code, 'class')).toContain('tok-propertyName')
    expect(classesAt('php', code, '$name')).toContain('tok-variableName')
    expect(classesAt('php', code, 'echo')).toContain('tok-keyword')
    expect(classesAt('php', '<?php echo 2; ?>', 'echo')).toContain('tok-keyword')
    expect(classesAt('php', '<?= $name ?>', '$name')).toContain('tok-variableName')
    expect(classesAt('php', '<a href="<?= $url ?>">link</a>', '$url')).toContain('tok-variableName')
  })
  it('does not mistake PHP-open text in plain strings/comments for a template', () => {
    const code = '$tag = "<?php"; /* <?= */\necho $tag; # plain comment'
    expect(classesAt('php', code, '<?php')).toContain('tok-string')
    expect(classesAt('php', code, '<?=')).toContain('tok-comment')
    expect(classesAt('php', code, 'echo')).toContain('tok-keyword')
    expect(classesAt('php', code, '# plain comment')).toContain('tok-comment')
  })
  it('keeps heredoc and multiline comments lexical without evaluating code', () => {
    const code = '$text = <<<LABEL\n# text\nLABEL;\nfunction run() { return 1; }\n/* multiline\n<?php $x */'
    expect(classesAt('php', code, '# text')).toContain('tok-string')
    expect(classesAt('php', code, 'function')).toContain('tok-keyword')
    expect(classesAt('php', code, '<?php')).toContain('tok-comment')
  })
})


describe('special-language bounded malformed input (#390)', () => {
  it.each(['spice', 'makefile', 'graphql', 'php'])('%s preserves valid token ranges and terminates on hostile-looking text', (id) => {
    const code = '"unterminated\n/* broken\n$(${$(nested#\n"""\n<?php\n<script>globalThis.evaluated = true</script>\n' + 'x'.repeat(20000)
    const ranges = highlightCodeRanges(id, code)
    let previousEnd = 0
    for (const range of ranges) {
      expect(range.from).toBeGreaterThanOrEqual(previousEnd)
      expect(range.to).toBeGreaterThan(range.from)
      expect(range.to).toBeLessThanOrEqual(code.length)
      previousEnd = range.to
    }
    expect(highlightCodeRanges(id, code)).toEqual(ranges)
  })
})

describe('malformed numeric atom cost (#390)', () => {
  it.each(['spice', 'graphql'])('%s consumes a long invalid numeric atom without rescanning every digit', (id) => {
    const code = '1'.repeat(32000) + '_'
    const started = performance.now()
    const ranges = highlightCodeRanges(id, code)
    const elapsed = performance.now() - started
    expect(ranges.some((range) => range.cls.split(' ').includes('tok-number'))).toBe(false)
    // Generous main-thread ceiling, not a language-wide timing benchmark. The
    // former suffix-by-suffix rejection takes seconds for this single line.
    expect(elapsed).toBeLessThan(1000)
  }, 10000)
})

describe('PHP prose before real tags (#390)', () => {
  it.each(["I'm here <?php echo 42; ?>", "I'm here <?php echo 42; ?> it's great"])(
    'does not let error-recovered prose quotes conceal PHP tokens: %s', (code) => {
      expect(classesAt('php', code, 'echo')).toContain('tok-keyword')
      expect(classesAt('php', code, '42')).toContain('tok-number')
    },
  )
})

describe('PHP literal opener scan cost (#390)', () => {
  it('checks a protected literal once even when it contains many opener examples', () => {
    const code = '$text = "' + '<?php '.repeat(64000) + '"; echo $text;'
    const started = performance.now()
    const ranges = highlightCodeRanges('php', code)
    const elapsed = performance.now() - started
    const opener = code.indexOf('<?php')
    expect(ranges.some((range) => range.from <= opener && range.to >= code.lastIndexOf('<?php') + 5 && range.cls === 'tok-string')).toBe(true)
    expect(ranges.some((range) => code.slice(range.from, range.to) === 'echo' && range.cls === 'tok-keyword')).toBe(true)
    expect(elapsed).toBeLessThan(1000)
  }, 10000)
})
