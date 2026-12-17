import { labCoursePackSchema, type LabCoursePack } from '@lms/contracts';

export const osExperimentsPack: LabCoursePack = labCoursePackSchema.parse({
  "schemaVersion": 1,
  "id": "course.os-experiments",
  "version": "0.1.0",
  "title": "操作系统多形态实验",
  "description": "覆盖观察验证、设计实现、故障诊断与开放探究四种真实实验形态；所有命令与测试在隔离的 WSL 用户态中运行，证据可回放、可评分、可导出。",
  "labs": [
    {
      "id": "lab.guided-fs",
      "version": "0.1.0",
      "title": "观察验证型 · 文件描述符、重定向与管道实证",
      "kind": "guided",
      "estimatedMinutes": 25,
      "summary": "先用真实文件内容验证 > 覆盖与 >> 追加，再观察 fd 1/fd 2 指向和 sort | grep | tee 多阶段管道数据流。",
      "outcomes": [
        "区分标准输出与标准错误、覆盖重定向与追加重定向",
        "从真实实验输出识别文件描述符的指向",
        "解释管道如何把前一个进程的标准输出接到后一个进程的标准输入"
      ],
      "priorKnowledge": [
        "Linux 命令行的输入输出概念",
        "知道 echo、cat、wc、sort 的基本用途"
      ],
      "readings": [
        {
          "id": "guide.reading.fd",
          "title": "实验导读：从文件描述符看重定向与管道",
          "body": "每个 Linux 进程启动时通常已有三个打开的文件描述符：0 标准输入、1 标准输出、2 标准错误。重定向在进程启动前替换某个描述符指向的文件：> 以截断方式打开文件，>> 以追加方式打开文件。管道是一段内核缓冲区，shell 把左侧命令的标准输出和右侧命令的标准输入接到同一管道；tee 在把输入写到文件的同时继续复制到标准输出，因此可以串联在管道中间。\n\n本实验只在你自己的隔离实验目录创建 stream.txt、words.txt 与 filtered.txt，不修改学习系统文件。"
        }
      ],
      "activities": [
        {
          "id": "guide.prior-check",
          "phase": "guide",
          "kind": "concept-check",
          "title": "课前知识检查：标准流与重定向",
          "points": 20,
          "objective": "确认你理解标准输出、标准错误以及两种输出重定向的差别。",
          "instructions": "先阅读实验导读再作答，答案需要说明每个概念，而不是只写符号。",
          "prompt": "Linux 进程的标准输出（fd 1）与标准错误（fd 2）默认连接到哪里？> 与 >> 都会重定向标准输出，它们对目标文件的处理有何不同？请结合 echo 写入后的文件内容说明。",
          "placeholder": "fd 1 默认…，fd 2 默认…；> 会…，>> 会…",
          "minLength": 40,
          "guide": [
            "说明 fd 1 与 fd 2 默认都连接到终端或屏幕",
            "说明 > 会截断/覆盖目标文件",
            "说明 >> 会在文件末尾追加"
          ],
          "rubric": [
            {
              "label": "标准输出指向终端/屏幕",
              "any": [
                "终端",
                "屏幕",
                "控制台",
                "stdout",
                "标准输出"
              ]
            },
            {
              "label": "标准错误指向终端/屏幕",
              "any": [
                "终端",
                "屏幕",
                "控制台",
                "stderr",
                "标准错误"
              ]
            },
            {
              "label": "> 截断或覆盖",
              "any": [
                "截断",
                "覆盖",
                "清空",
                "重写",
                "替换",
                "原有内容消失"
              ]
            },
            {
              "label": ">> 追加到末尾",
              "any": [
                "追加",
                "末尾",
                "后面",
                "附加",
                "append"
              ]
            }
          ],
          "modelAnswer": "fd 1 标准输出和 fd 2 标准错误默认都连接到终端屏幕。> 以截断方式打开目标文件，原有内容被清空后写入；>> 以追加方式从文件末尾继续写，保留原有内容。",
          "contradictions": [
            {
              "pattern": "(标准输出|fd\\s*1)[^。；，]{0,8}(不是|并非|不连接到?)[^。；，]{0,6}(终端|屏幕)",
              "reason": "错误描述标准输出默认去向"
            },
            {
              "pattern": "(>>|双大于号)[^。；，不]{0,8}(覆盖|截断|清空)",
              "reason": "把追加重定向错误描述为覆盖或截断"
            }
          ]
        },
        {
          "id": "guide.redirect-run",
          "phase": "practice",
          "kind": "command",
          "title": "真实运行：观察重定向后的文件与描述符",
          "points": 30,
          "objective": "通过 wc、cat、readlink 观察覆盖/追加的文件行数与当前 shell 的 fd 1、fd 2。",
          "instructions": "点击运行。脚本先在隔离目录写出含4行、55字节旧内容的 stream.txt，打印 before_lines 与 before_bytes；随后只用 > 写入更短的 alpha、beta，打印截断后的行数、字节数并用 grep -c 核对残留旧行数；再用 >> 追加 gamma 并打印行数、字节变化。最后真实 cat 文件，向标准错误写 stderr_visible_here，并查看 fd1/fd2。注意：stderr 文本由命令桥输出在独立的 [stderr] 区域，不混入标准输出；业务规则仍核对它不进入 stdout，同时测试会验证界面/证据中真实 stderr 文本无乱码。",
          "runtime": "wsl-shell",
          "script": "printf 'old-line-one\\nold-line-two\\nold-line-three\\nold-line-four\\n' > stream.txt\nprintf 'before_lines='; wc -l < stream.txt | tr -d ' '\nprintf 'before_bytes='; wc -c < stream.txt | tr -d ' '\nprintf 'alpha\\nbeta\\n' > stream.txt\nprintf 'lines_after_first='; wc -l < stream.txt | tr -d ' '\nprintf 'bytes_after_first='; wc -c < stream.txt | tr -d ' '\nprintf 'old_lines_remaining='; { grep -c '^old-line-' stream.txt || true; }\nprintf 'gamma\\n' >> stream.txt\nprintf 'lines_after_append='; wc -l < stream.txt | tr -d ' '\nprintf 'bytes_after_append='; wc -c < stream.txt | tr -d ' '\nprintf '%s\\n' '--- stream.txt ---'; cat stream.txt\nprintf 'stderr_visible_here\\n' >&2\nprintf 'fd1='; readlink /proc/$$/fd/1\nprintf 'fd2='; readlink /proc/$$/fd/2",
          "expectedContains": [
            "before_lines=4",
            "before_bytes=55",
            "lines_after_first=2",
            "bytes_after_first=11",
            "old_lines_remaining=0",
            "lines_after_append=3",
            "bytes_after_append=17",
            "alpha",
            "beta",
            "gamma",
            "fd1=",
            "fd2="
          ],
          "expectedAbsent": [
            "old-line-one",
            "old-line-two",
            "old-line-three",
            "old-line-four",
            "stderr_visible_here"
          ],
          "timeoutMs": 15000,
          "successMessage": "已在真实 WSL 中证明 > 截断（4行/55字节→2行/11字节、残留旧行0），再证明 >> 追加 gamma（3行/17字节）；stderr_visible_here 保留在独立 stderr。"
        },
        {
          "id": "guide.pipeline-run",
          "phase": "practice",
          "kind": "command",
          "title": "真实运行：多阶段管道筛选与计数",
          "points": 30,
          "objective": "用 sort | grep -v | tee 观察四行输入经过管道后剩三行，并用退出码核对管道完成。",
          "instructions": "点击运行。脚本打印目标管道 sort words.txt | grep -v \"^delta$\" | tee filtered.txt 的完整命令与筛选结果，并在紧接该管道的下一行用 pipeline_status=$? 捕获退出码，再打印 pipeline_exit。随后才统计 filtered.txt 的行数。pipeline_exit 对应的是上述目标 sort|grep|tee 管道，不是后续任何其它命令。",
          "runtime": "wsl-shell",
          "script": "printf 'delta\\nalpha\\ncharlie\\nbeta\\n' > words.txt\nprintf 'input_lines='; wc -l < words.txt | tr -d ' '\nprintf '%s\\n' '--- target-pipeline: sort words.txt | grep -v \"^delta$\" | tee filtered.txt ---'\nsort words.txt | grep -v '^delta$' | tee filtered.txt\npipeline_status=$?\nprintf 'pipeline_exit=%s\\n' \"$pipeline_status\"\nprintf 'filtered_lines='; wc -l < filtered.txt | tr -d ' '",
          "expectedContains": [
            "input_lines=4",
            "target-pipeline: sort words.txt | grep -v \"^delta$\" | tee filtered.txt",
            "alpha",
            "beta",
            "charlie",
            "pipeline_exit=0",
            "filtered_lines=3"
          ],
          "expectedAbsent": [
            "delta\n"
          ],
          "timeoutMs": 15000,
          "successMessage": "目标管道 sort|grep|tee 的退出码已在紧随其后的语句捕获为 pipeline_exit=0，输入4行过滤后3行。"
        },
        {
          "id": "guide.interpret",
          "phase": "practice",
          "kind": "submission",
          "title": "实验解读：用真实字段值证明截断、追加、管道退出码与stderr",
          "points": 20,
          "objective": "把实测字段值与描述符、重定向、管道退出码和标准错误分离对应起来；数值与真实输出不一致时不得进入复核。",
          "instructions": "根据刚才两次真实运行逐项作答。所有实测数值必须写成“字段=实际数值”，不要把字段名与别的数字或旧猜测混写；说明追加时写出真实单词，不得写成其它词。自动预检会逐字段对照原始输出，任何缺失、错值或与实测矛盾都会拒绝并指出具体字段；全部一致后才进入教师复核。",
          "prompt": "根据刚才两次真实运行回答：①覆盖前 stream.txt 有几行、几字节？用 > 写入 alpha、beta 后 lines_after_first 和 bytes_after_first 是多少？old_lines_remaining 是多少？这如何证明 > 截断了更长的旧内容？②>> 实际追加的单词是什么？lines_after_append 和 bytes_after_append 是多少？③管道 input_lines、filtered_lines 各是多少？过滤后输出哪些词、哪个词被过滤？pipeline_exit 的值是多少，它对应紧随哪一条目标管道命令的退出状态？④stderr_visible_here 出现在哪个流或描述符？为什么不在标准输出里？",
          "placeholder": "请逐项包含：before_lines=…、before_bytes=…、lines_after_first=…、bytes_after_first=…、old_lines_remaining=…、lines_after_append=…、bytes_after_append=…、input_lines=…、filtered_lines=…、pipeline_exit=…；文字解释中写出实际追加的单词、被过滤单词以及 stderr 所在的描述符。",
          "minLength": 120,
          "guide": [
            "按“字段=数值”原样写出：before_lines、before_bytes、lines_after_first、bytes_after_first、old_lines_remaining、lines_after_append、bytes_after_append、input_lines、filtered_lines、pipeline_exit 的真实值",
            "用字节/行数下降和 old_lines_remaining=0 说明 > 清空旧内容后写入更短内容",
            "明确写出 >> 实际追加的单词 gamma，并说明行数/字节随之变化",
            "说明 sort|grep -v|tee 过滤掉 delta 后剩 alpha、beta、charlie；pipeline_exit 是紧接该目标管道保存的退出码",
            "说明 stderr_visible_here 属于标准错误 fd 2，与标准输出 fd 1 分离"
          ],
          "requiredGroups": [
            {
              "label": "实际追加的词是 gamma",
              "any": [
                "gamma"
              ]
            },
            {
              "label": "解释 > 截断/覆盖旧内容",
              "any": [
                "截断",
                "覆盖",
                "清空",
                "重写",
                "替换",
                "丢弃"
              ]
            },
            {
              "label": "解释 >> 在末尾追加导致增加",
              "any": [
                "追加",
                "末尾",
                "增加",
                "变多",
                "多出",
                "多了一行"
              ]
            },
            {
              "label": "说明管道过滤了 delta",
              "any": [
                "grep",
                "过滤",
                "delta",
                "sort",
                "tee",
                "管道"
              ]
            },
            {
              "label": "说明标准错误分离",
              "any": [
                "stderr",
                "fd 2",
                "fd2",
                "标准错误",
                "描述符 2",
                "描述符2"
              ]
            }
          ],
          "modelNote": "示例（仍需用自己的话完整说明）：before_lines=4、before_bytes=55；执行 > 后 lines_after_first=2、bytes_after_first=11、old_lines_remaining=0，说明旧的长内容被截断，只保留新写的 alpha 与 beta。随后 >> 实际追加 gamma，因此 lines_after_append=3、bytes_after_append=17。管道命令 sort words.txt | grep -v \"^delta$\" | tee filtered.txt 的 input_lines=4、filtered_lines=3，输出 alpha、beta、charlie，过滤掉 delta；紧接该管道保存的 pipeline_exit=0 对应它自身的退出状态。stderr_visible_here 是标准错误 fd 2 的文本，与标准输出 fd 1 分离，所以不在 stdout 中。",
          "evidenceKind": "learner.experiment-interpretation",
          "contradictions": [
            {
              "pattern": "(?:追加(?:的)?(?:内容|词|值)?(?:是|为|:|：|=)?\\s*|>>\\s*(?:追加)?\\s*(?:是|为|:|：|=)?\\s*)beta",
              "reason": "真实 >> 追加的单词是 gamma，不是 beta"
            },
            {
              "pattern": "(?:追加(?:的)?(?:内容|词|值)?(?:是|为|:|：|=)?\\s*)alpha",
              "reason": "真实 >> 追加的单词是 gamma，不是 alpha"
            }
          ],
          "measuredFields": [
            {
              "field": "before_lines",
              "label": "覆盖前旧文件行数",
              "expectedNumber": 4
            },
            {
              "field": "before_bytes",
              "label": "覆盖前旧文件字节数",
              "expectedNumber": 55
            },
            {
              "field": "lines_after_first",
              "label": ">写入alpha/beta后行数",
              "expectedNumber": 2
            },
            {
              "field": "bytes_after_first",
              "label": ">写入alpha/beta后字节数",
              "expectedNumber": 11
            },
            {
              "field": "old_lines_remaining",
              "label": "覆盖后残留旧内容行数",
              "expectedNumber": 0
            },
            {
              "field": "lines_after_append",
              "label": ">>追加gamma后行数",
              "expectedNumber": 3
            },
            {
              "field": "bytes_after_append",
              "label": ">>追加gamma后字节数",
              "expectedNumber": 17
            },
            {
              "field": "input_lines",
              "label": "管道原始输入行数",
              "expectedNumber": 4
            },
            {
              "field": "filtered_lines",
              "label": "管道过滤后行数",
              "expectedNumber": 3
            },
            {
              "field": "pipeline_exit",
              "label": "紧接 sort|grep|tee 保存的退出码",
              "expectedNumber": 0
            }
          ]
        }
      ]
    },
    {
      "id": "lab.implementation-pipe",
      "version": "0.1.0",
      "title": "设计实现型 · 用 fork、pipe 与 dup2 捕获管道输出",
      "kind": "implementation",
      "estimatedMinutes": 40,
      "summary": "在隔离 Python 进程中用操作系统原语搭建两进程管道，把右侧命令的标准输出捕获到父进程缓冲区，并通过隐藏行为测试验证。",
      "outcomes": [
        "用两个 pipe 说明 forward 数据流与 capture 数据流的端点分配",
        "用 fork、dup2、execvp、close 与 waitpid 构建真实管道并捕获输出",
        "用真实测试结果解释关闭写端产生 EOF 以及父进程回收子进程的必要性"
      ],
      "priorKnowledge": [
        "进程、fork、exec 与 waitpid",
        "文件描述符 0/1/2 与管道是单向字节流"
      ],
      "readings": [
        {
          "id": "impl.reading.pipe",
          "title": "实现导读：两个管道与三组描述符",
          "body": "管道有一对端点：读端 r 和写端 w。若要让左边命令的标准输出成为右边命令的标准输入，可在 fork 前创建 forward pipe(fwd_r, fwd_w)。左子进程关闭 fwd_r，把 fwd_w 复制到 fd 1（dup2），关闭多余副本后 execvp 左边命令，于是它的标准输出进入管道。右子进程关闭 fwd_w，把 fwd_r 复制到 fd 0，execvp 右边命令。\n\n为了把右命令的输出返回给 Python 调用者而不是打印到宿主终端，还需要第二个 capture pipe(out_r, out_w)：右子进程把 out_w 复制到 fd 1，父进程关闭 out_w 与 forward 两端，只从 out_r 读到 EOF。只要还有进程持有 out_w 的写端未关闭，父进程就读不到 EOF，因此每个进程都必须关闭自己不再使用的描述符。最后父进程对两个子 PID 调用 waitpid，回收它们并避免僵尸。"
        }
      ],
      "activities": [
        {
          "id": "impl.design-check",
          "phase": "guide",
          "kind": "concept-check",
          "title": "设计准备：端点分配与 EOF",
          "points": 20,
          "objective": "在编码前说明 forward/capture 两条管道与 close/waitpid 的责任。",
          "instructions": "阅读实现导读后作答，说明数据如何流经两个管道，以及为什么必须关闭不用的端点。",
          "prompt": "要用两个子进程实现 left | right 并把 right 的标准输出捕获到父进程，需要哪些管道端点？父进程和两个子进程分别如何处理这些端点？如果父进程一直不关闭 capture 管道的写端，会观察到什么现象？为什么最后还要 waitpid？",
          "placeholder": "forward 管道…；左子进程 dup2…；右子进程…；父进程关闭…；否则…；waitpid…",
          "minLength": 50,
          "guide": [
            "区分 forward 管道与 capture 管道",
            "说明左子进程把 forward 写端 dup2 到 fd 1，右子进程把 forward 读端 dup2 到 fd 0",
            "说明右子进程把 capture 写端 dup2 到 fd 1，父进程关闭写端后从读端读到 EOF",
            "说明不关闭写端会阻止 EOF，waitpid 回收子进程与退出状态"
          ],
          "rubric": [
            {
              "label": "forward 与 capture 两条管道",
              "any": [
                "forward",
                "前向",
                "第一个管道",
                "第二个管道",
                "两个管道",
                "两条管道",
                "capture",
                "捕获管道"
              ]
            },
            {
              "label": "dup2 重定向标准输入/输出",
              "any": [
                "dup2",
                "重定向",
                "复制到",
                "复制 fd",
                "标准输出",
                "标准输入"
              ]
            },
            {
              "label": "关闭未使用端点产生 EOF",
              "any": [
                "关闭",
                "close",
                "eof",
                "文件结束",
                "读端",
                "写端"
              ]
            },
            {
              "label": "waitpid 回收子进程",
              "any": [
                "waitpid",
                "wait",
                "回收",
                "退出状态",
                "子进程结束"
              ]
            }
          ],
          "modelAnswer": "需要 forward pipe 连接左命令输出与右命令输入，再用 capture pipe 把右命令输出送回父进程。左子关闭不需要的端点，把 forward 写端 dup2 到 fd 1 后 execvp；右子把 forward 读端 dup2 到 fd 0、capture 写端 dup2 到 fd 1 后 execvp。父进程关闭 forward 两端与 capture 写端，从 capture 读端读至 EOF。若不关闭写端，读端永远不会 EOF，读取会阻塞；waitpid 用于回收两个子进程并取得退出状态，避免僵尸。",
          "contradictions": [
            {
              "pattern": "(无需|不用|不需要|不必)[^。；，]{0,6}(关闭|close)",
              "reason": "错误声称可以省略关闭未使用端点"
            },
            {
              "pattern": "(无需|不用|不需要|不必)[^。；，]{0,8}(waitpid|wait|回收|收割)",
              "reason": "错误声称无需回收子进程"
            }
          ]
        },
        {
          "id": "impl.code-pipeline",
          "phase": "practice",
          "kind": "code",
          "title": "核心实现：capture_pipeline(left_cmd, right_cmd)",
          "points": 50,
          "objective": "不用 subprocess 或 shell，用真实进程与管道原语完成并捕获 left_cmd | right_cmd 的 UTF-8 输出。",
          "instructions": "在隔离的 WSL Python 进程中实现 capture_pipeline。参数是两个 argv 列表；返回右命令写入标准输出的完整 UTF-8 字符串。实现必须创建两个子进程并把 forward 管道接到右命令的标准输入，同时把右命令输出经 capture 管道读回父进程。调用者的标准输出保持原样，不向屏幕泄漏结果。点击运行后隐藏行为测试会在真实环境中逐个执行并返回结果。",
          "starterCode": "import os\n\ndef capture_pipeline(left_cmd, right_cmd):\n    \"\"\"Run left_cmd | right_cmd without subprocess or a shell and return the\n    UTF-8 text written by right_cmd to its standard output.\n\n    left_cmd and right_cmd are argv lists such as ['echo', 'hello'].\n    Build the pipeline from os.pipe(), os.fork(), os.dup2() and os.execvp().\n    Read the captured bytes in the parent, close unused descriptors, and reap\n    both children with os.waitpid(). The caller's stdin/stdout must stay intact.\n    \"\"\"\n    # TODO: create a forward pipe and a capture pipe, fork twice, wire fd 0/1.\n    raise NotImplementedError\n",
          "prompt": "补全 capture_pipeline(left_cmd, right_cmd)，返回管道右端的标准输出文本。",
          "language": "python",
          "timeoutMs": 8000,
          "guide": [
            "创建 forward pipe 与 capture pipe；记录三个需要在父进程关闭的写端/读端",
            "第一次 fork 左子进程：关闭无关端点，dup2(forward_w, 1)，execvp(left_cmd[0], left_cmd)，失败则 os._exit(127)",
            "第二次 fork 右子进程：dup2(forward_r, 0) 与 dup2(capture_w, 1)，关闭多余端点后 execvp(right_cmd[0], right_cmd)",
            "父进程关闭 forward 两端与 capture_w，循环 os.read(capture_r, 65536) 直到 EOF，最后对两个子 PID 调用 os.waitpid 并解码 UTF-8"
          ],
          "evidenceKind": "code.run",
          "entryFunction": "capture_pipeline",
          "graderId": "capture-pipeline-v1",
          "publicExamples": [
            {
              "name": "公开样例 printf | tr",
              "args": [
                [
                  "/usr/bin/printf",
                  "alpha\nbeta\n"
                ],
                [
                  "/usr/bin/tr",
                  "a-z",
                  "A-Z"
                ]
              ],
              "expected": "ALPHA\nBETA\n"
            }
          ]
        },
        {
          "id": "impl.notes",
          "phase": "post",
          "kind": "submission",
          "title": "实现说明：用真实运行证据解释描述符生命周期",
          "points": 30,
          "objective": "把通过的测试结果与关闭端点、等待子进程的设计决策联系起来。",
          "instructions": "提交实现说明。需要引用测试通过情况或实际输出，并解释关键系统调用的作用；会保存为独立证据并进入导出报告。",
          "prompt": "写出你的 capture_pipeline 实际通过了几项行为测试、任意一项真实输出；然后解释左/右子进程的 dup2 分别改变了哪个标准描述符，为什么父进程关闭 capture 写端后才能读到 EOF，以及为什么必须对两个子进程 waitpid。",
          "placeholder": "本次通过了…项测试，例如输出…；左子进程 dup2(…,1)…；右子进程…；父进程关闭…；waitpid…",
          "minLength": 60,
          "guide": [
            "写出实际测试通过数量或真实输出",
            "解释 dup2 对 fd 0/1 的替换和 execvp 的映像替换",
            "说明未关闭写端会导致 EOF 不出现",
            "说明 waitpid 回收子进程、保存退出状态并防止僵尸"
          ],
          "requiredGroups": [
            {
              "label": "引用真实测试或输出证据",
              "any": [
                "通过",
                "测试",
                "输出",
                "alpha",
                "pipe-ok",
                "5/5",
                "项"
              ]
            },
            {
              "label": "解释 dup2 重定向",
              "any": [
                "dup2",
                "fd 0",
                "fd 1",
                "标准输入",
                "标准输出",
                "重定向"
              ]
            },
            {
              "label": "解释关闭写端与 EOF",
              "any": [
                "关闭",
                "close",
                "eof",
                "文件结束",
                "写端",
                "阻塞"
              ]
            },
            {
              "label": "解释 waitpid 回收",
              "any": [
                "waitpid",
                "wait",
                "回收",
                "退出状态",
                "僵尸",
                "子进程结束"
              ]
            }
          ],
          "modelNote": "示例：我通过了全部 5 项行为测试，例如 printf | tr 返回 ALPHA/BETA 大写文本。左子进程 dup2(forward_w, 1) 把 forward 写端变成 fd 1，execvp 后标准输出进入管道；右子进程把 forward 读端 dup2 到 fd 0、capture 写端到 fd 1。父进程关闭自己的写端副本后，等右子进程退出，所有写端关闭，os.read 才读到 EOF。最后 waitpid 两次回收退出状态，避免僵尸进程。",
          "evidenceKind": "learner.implementation-notes",
          "contradictions": [
            {
              "pattern": "(无需|不用|不需要|不必)[^。；，]{0,6}(关闭|close)",
              "reason": "错误声称可以不关闭写端"
            },
            {
              "pattern": "(无需|不用|不需要|不必)[^。；，]{0,8}(waitpid|wait|回收|收割)",
              "reason": "错误声称无需回收子进程"
            }
          ]
        }
      ]
    },
    {
      "id": "lab.diagnosis-zombie",
      "version": "0.1.0",
      "title": "故障诊断型 · 失联的采集进程与僵尸子进程",
      "kind": "diagnosis",
      "estimatedMinutes": 35,
      "summary": "在隔离夹具中复现采集器退出后留下三个 Z 状态子进程的故障；运行观察命令、定位未回收的根因、提交修复代码并通过真实进程行为验证。",
      "outcomes": [
        "能从真实运行输出与 /proc/<pid>/stat 识别僵尸状态 Z",
        "解释父进程 wait/waitpid 回收退出状态的必要性",
        "修复故障采集器并用真实行为测试证明不再积累僵尸子进程"
      ],
      "priorKnowledge": [
        "fork 创建的子进程通过 exit/_exit 退出",
        "ps 的 STAT 列与 /proc 文件系统",
        "父进程需等待并回收子进程"
      ],
      "readings": [
        {
          "id": "diag.reading.zombie",
          "title": "诊断手册：僵尸进程是什么、不是什么",
          "body": "子进程终止后，内核保留它的退出状态和少量任务结构直到父进程调用 wait/waitpid 读取。这段时期进程状态为 Z（zombie）。僵尸已经不再运行，不占用 CPU，也不能通过 kill 再次杀死；它需要父进程回收，或者由内核在其父进程退出后重新安排收养与回收。\n\n在 Linux 上，/proc/<pid>/stat 的第三个字段是状态字母；已回收的 PID 不再拥有可读的 /proc 条目。修复采集器时，应在子进程退出后对每个子 PID 调用 os.waitpid(pid, 0)，及时收割退出状态，再检查是否还存在 Z 状态。"
        }
      ],
      "activities": [
        {
          "id": "diag.concept",
          "phase": "guide",
          "kind": "concept-check",
          "title": "诊断准备：僵尸状态与回收",
          "points": 20,
          "objective": "确认你理解僵尸进程表现及 waitpid 的作用。",
          "instructions": "阅读诊断手册后作答，用完整因果解释回答两个问题。",
          "prompt": "子进程已经退出但父进程尚未调用 wait/waitpid 时会留下什么状态？为什么对这样的子进程执行 kill -9 也不能把它清除？父进程应调用什么来回收它？",
          "placeholder": "子进程处于…状态；它已经…所以 kill…；父进程需要调用…读取退出状态，之后…",
          "minLength": 35,
          "guide": [
            "指出僵尸状态 Z / zombie",
            "说明进程已经退出、不执行指令，信号无法再杀死它",
            "指出父进程应调用 wait/waitpid 回收退出状态"
          ],
          "rubric": [
            {
              "label": "僵尸状态 Z/zombie",
              "any": [
                "僵尸",
                "zombie",
                "状态 z",
                "状态为 z",
                "为z",
                "字母z"
              ]
            },
            {
              "label": "已退出所以 kill 无效",
              "any": [
                "已经退出",
                "已退出",
                "已终止",
                "不再运行",
                "已经结束",
                "已经死亡",
                "不再执行",
                "退出后",
                "已死"
              ]
            },
            {
              "label": "wait/waitpid 回收其退出状态",
              "any": [
                "waitpid",
                "wait",
                "回收",
                "收割",
                "读取退出状态"
              ]
            }
          ],
          "modelAnswer": "已退出但未被父进程回收的子进程处于僵尸状态 Z。它已经终止、不再执行任何指令，只保留退出状态等任务结构，因此 kill -9 对它没有作用；父进程必须调用 waitpid 读取退出状态并回收，之后内核才释放相应结构。",
          "contradictions": [
            {
              "pattern": "(kill|杀死|终止信号)[^。；，]{0,10}(可以|能够|能)[^。；，]{0,6}(清除|杀死|消灭|结束)[^。；，]{0,6}(僵尸|zombie|它)",
              "reason": "错误声称信号可以清除已退出僵尸"
            },
            {
              "pattern": "(不需要|无需|不用|不必)[^。；，]{0,4}(waitpid|wait|回收|收割)",
              "reason": "错误声称父进程无需回收"
            }
          ]
        },
        {
          "id": "diag.repair",
          "phase": "practice",
          "kind": "diagnosis",
          "title": "故障排查：修复积累僵尸子进程的采集器",
          "points": 80,
          "objective": "根据实际运行输出和源码定位未回收子进程的根因，提交解释与修复后的 collect_children() 并通过真实行为测试。",
          "instructions": "先点击右侧观察命令：①真实运行 collector.py，读取每个 child 的 state 与 zombies 值；②查看采集器源码与服务日志。然后写出根因，并将修复后的完整 Python 代码填入编辑器运行验证。评分父进程会在隔离学员进程中真实调用你的 collect_children()，并从操作系统 /proc 独立观测实际创建与回收的子进程：必须真实创建并回收 3 个子进程、函数返回后无残留。请保留采集器已有的 time.sleep(0.25) 观察窗口，不要删除它或只返回常量；不使用自报计数。若夹具状态混乱，可重置本实验后重新开始。",
          "prompt": "结合观察到的状态字母与源码，说明僵尸子进程为何积累，提交根因解释和修复后的完整代码。",
          "starterCode": "import os\nimport time\n\ndef collect_children():\n    \"\"\"Spawn three short-lived children and return how many are still zombies.\"\"\"\n    children = []\n    for _ in range(3):\n        pid = os.fork()\n        if pid == 0:\n            os._exit(0)\n        children.append(pid)\n    time.sleep(0.25)\n    zombies = 0\n    for pid in children:\n        try:\n            with open(f\"/proc/{pid}/stat\", \"r\", encoding=\"utf-8\") as fh:\n                state = fh.read().split()[2]\n        except FileNotFoundError:\n            state = \"gone\"\n        if state == \"Z\":\n            zombies += 1\n        print(f\"child {pid}: state={state}\", flush=True)\n    print(f\"zombies={zombies}\", flush=True)\n    # BUG: exited children are never reaped by their parent.\n    return zombies\n\nif __name__ == \"__main__\":\n    result = collect_children()\n    print(f\"collector_result={result}\", flush=True)\n",
          "repairFilename": "collector.py",
          "fixture": [
            {
              "path": "service.log",
              "content": "[2026-12-16 22:10:01] collector started pid=1842\n[2026-12-16 22:10:01] spawned worker 1843 (exit immediately)\n[2026-12-16 22:10:01] spawned worker 1844 (exit immediately)\n[2026-12-16 22:10:01] spawned worker 1845 (exit immediately)\n[2026-12-16 22:10:02] observed child states: Z Z Z\n[2026-12-16 22:10:02] collector exited without reading child exit status"
            }
          ],
          "observeCommands": [
            {
              "id": "run-buggy",
              "label": "运行故障采集器",
              "description": "执行当前夹具内的 collector.py，观察三个 child 的 state 与 zombies 数量。",
              "runtime": "wsl-python",
              "script": "with open(\"collector.py\", \"r\", encoding=\"utf-8\") as fh:\n    source = fh.read()\nexec(compile(source, \"collector.py\", \"exec\"), {\"__name__\": \"__main__\"})",
              "timeoutMs": 10000
            },
            {
              "id": "view-source",
              "label": "查看采集器源码",
              "description": "读取夹具中 collector.py 的当前内容，定位负责回收子进程的代码。",
              "runtime": "wsl-shell",
              "script": "sed -n \"1,120p\" collector.py",
              "timeoutMs": 8000
            },
            {
              "id": "view-log",
              "label": "查看服务日志",
              "description": "读取故障现场留下的 service.log。",
              "runtime": "wsl-shell",
              "script": "cat service.log",
              "timeoutMs": 8000
            }
          ],
          "rootCauseRubric": [
            {
              "label": "指出子进程处于僵尸状态 Z",
              "any": [
                "僵尸",
                "zombie",
                "状态 z",
                "状态为 z",
                "为z",
                "字母z"
              ]
            },
            {
              "label": "父进程没有 wait/waitpid 回收",
              "any": [
                "waitpid",
                "wait",
                "回收",
                "收割",
                "读取退出状态"
              ]
            },
            {
              "label": "说明需要父进程主动回收子进程",
              "any": [
                "父进程",
                "每个子",
                "子进程",
                "children",
                "pid",
                "主动",
                "及时",
                "调用"
              ]
            }
          ],
          "minExplanation": 20,
          "guide": [
            "观察 collector.py 的输出：三个子进程用 os._exit(0) 立即退出，但父进程稍后仍看到 state=Z、zombies=3",
            "根因是父进程从未对子 PID 调用 os.waitpid；退出状态一直未被读取",
            "在每个子进程退出后对每个 pid 调用 os.waitpid(pid, 0) 回收；回收后 /proc/<pid> 不再存在，zombies 应为 0",
            "不要用 os.kill 或修改输出计数来掩盖；真实行为测试会再次调用 collect_children() 并检查返回值"
          ],
          "timeoutMs": 10000,
          "evidenceKind": "diagnosis.repair",
          "repairFunction": "collect_children",
          "verifyChildren": {
            "functionName": "collect_children",
            "expectedChildren": 3
          },
          "contradictions": [
            {
              "pattern": "(不需要|无需|不用|不必)[^。；，]{0,4}(waitpid|wait|回收|收割)",
              "reason": "错误声称父进程无需回收"
            },
            {
              "pattern": "(僵尸|zombie)[^。；，]{0,8}(可以被|能被|可以用)(kill|信号)(杀死|清除)",
              "reason": "错误声称信号可清除僵尸"
            }
          ],
          "graderId": "zombie-reap-v1",
          "publicExamples": [
            {
              "name": "公开必要条件：返回0",
              "args": [],
              "expected": 0
            }
          ]
        }
      ]
    },
    {
      "id": "lab.inquiry-cputime",
      "version": "0.1.0",
      "title": "探究型 · CPU 时间与挂钟时间：计算与等待的差异",
      "kind": "inquiry",
      "estimatedMinutes": 35,
      "summary": "自选一条研究路径：改变整数计算量，或比较忙计算与 sleep 等待；先提出假设，再运行真实 Python 计时实验，从原始输出复现测量数据，并引用实测数值形成有证据的结论。两条路径均被接受。",
      "outcomes": [
        "区分进程消耗的 CPU 时间与真实流逝的挂钟时间",
        "能从真实计时实验输出读取数据并忠实复现测量值",
        "能提出可检验假设，引用具体测量数值并基于证据形成结论"
      ],
      "priorKnowledge": [
        "进程有运行、就绪、阻塞等状态",
        "time.sleep 会让进程等待而不是持续占用处理器"
      ],
      "readings": [
        {
          "id": "inquiry.reading.time",
          "title": "探究导读：两种时间计量",
          "body": "挂钟时间（wall-clock time）是现实世界流逝的时间，用 perf_counter 测量；CPU 时间只统计进程真正在处理器上执行用户态或内核态指令的时长，用 process_time 测量。一个进程可能挂钟时间过去了很久却几乎不消耗 CPU，例如调用 sleep 主动阻塞；也可能一直计算，使 CPU 时间随有效指令数量增长。\n\n本实验允许选择任意一种方案。测量存在正常系统抖动，但同一次运行中的数值是可核对的：你的报告需要从实际 stdout 中抄录数据并解释这些具体数据。"
        }
      ],
      "activities": [
        {
          "id": "inquiry.cpu",
          "phase": "practice",
          "kind": "inquiry",
          "title": "探究任务：工作负载、CPU 时间与挂钟时间的关系",
          "points": 100,
          "objective": "提出可检验假设，选择并真实运行一种实验方案，复现数据并用实际测量值支撑结论。",
          "instructions": "步骤：①写下你选择该方案时的假设；②在方案 A 或方案 B 中二选一，点击运行实验；③阅读真实原始输出的 LMS_MEASUREMENTS 与计时说明，将显示的测量值填入复现数据栏；④根据实测数值写结论，至少引用一个测得的数。两种方案都是正当路径，评分依据是假设明确、数据真实复现、结论与所选观测一致。",
          "prompt": "请选择方案 A 或方案 B 中的任意一条路径完成探究。A 关注计算量增加时 CPU 时间与挂钟时间的变化；B 关注忙计算与 sleep 等待时 CPU 时间与挂钟时间的差异。没有唯一正确路线，真实数据与合理解释同样重要。",
          "hypothesisPrompt": "我的假设：我认为在该方案中哪些时间会变化、哪些几乎不变？为什么？（至少 15 个有效字符）",
          "hypothesisMinLength": 15,
          "experimentOptions": [
            {
              "id": "option.compute",
              "title": "方案 A：把整数累加计算量提高约六倍",
              "description": "同一进程依次完成 900,000 次与 5,400,000 次整数累加，分别记录 CPU 时间与挂钟时间（毫秒）。适合研究计算量增长与两种时间的关系。",
              "runtime": "wsl-python",
              "script": "import json, time\ndef workload(n):\n    c0 = time.process_time()\n    w0 = time.perf_counter()\n    acc = 0\n    for i in range(n):\n        acc += i % 7\n    cpu_ms = (time.process_time() - c0) * 1000.0\n    wall_ms = (time.perf_counter() - w0) * 1000.0\n    return cpu_ms, wall_ms, acc\nsmall_cpu, small_wall, small_acc = workload(900_000)\nlarge_cpu, large_wall, large_acc = workload(5_400_000)\nvalues = {\"cpu_small_ms\": round(small_cpu, 3), \"wall_small_ms\": round(small_wall, 3), \"cpu_large_ms\": round(large_cpu, 3), \"wall_large_ms\": round(large_wall, 3)}\nprint(json.dumps({\"checksum_small\": small_acc, \"checksum_large\": large_acc}))\nprint(\"LMS_MEASUREMENTS \" + json.dumps(values))",
              "timeoutMs": 20000,
              "measurements": [
                {
                  "key": "cpu_small_ms",
                  "label": "小负载 CPU 时间",
                  "unit": "ms"
                },
                {
                  "key": "wall_small_ms",
                  "label": "小负载挂钟时间",
                  "unit": "ms"
                },
                {
                  "key": "cpu_large_ms",
                  "label": "大负载 CPU 时间",
                  "unit": "ms"
                },
                {
                  "key": "wall_large_ms",
                  "label": "大负载挂钟时间",
                  "unit": "ms"
                }
              ],
              "conclusionRubric": [
                {
                  "label": "提到 CPU 时间或 process_time",
                  "any": [
                    "cpu",
                    "process_time",
                    "处理器时间",
                    "计算时间",
                    "用户态",
                    "cpu时间"
                  ]
                },
                {
                  "label": "指出随计算量或负载增加而增长",
                  "any": [
                    "增加",
                    "增长",
                    "变大",
                    "变长",
                    "上升",
                    "提高",
                    "更多",
                    "约六倍",
                    "约6倍",
                    "倍数",
                    "随",
                    "正比",
                    "更高"
                  ]
                },
                {
                  "label": "把增长与计算量/循环/指令联系",
                  "any": [
                    "计算量",
                    "循环",
                    "累加",
                    "负载",
                    "指令",
                    "计算次数",
                    "工作量",
                    "运算"
                  ]
                },
                {
                  "label": "提到挂钟时间或与实际时间对比",
                  "any": [
                    "挂钟",
                    "墙钟",
                    "wall",
                    "perf_counter",
                    "实际耗时",
                    "实际时间",
                    "流逝",
                    "总耗时",
                    "耗时"
                  ]
                }
              ],
              "conclusionHint": "可围绕“CPU 时间随计算量增加而增长；挂钟时间也增长且通常略高于 CPU 时间，因为还包含等待与调度开销”作答。",
              "requiredCitationKeys": [
                "cpu_small_ms",
                "cpu_large_ms"
              ],
              "contradictions": [
                {
                  "pattern": "(cpu|处理器)[^。；，]{0,10}(不会|没有|并未|不再|并不)(随|随着)?[^。；，]{0,8}(增加|增长|上升|提高|变大|变化)",
                  "reason": "与观测相反地否认 CPU 时间随计算量增长"
                },
                {
                  "pattern": "(计算|循环|累加|负载|指令)[^。；，]{0,10}(不|没有|不会)(消耗|占用|使用)[^。；，]{0,4}(cpu|处理器)",
                  "reason": "与观测相反地否认计算占用处理器"
                },
                {
                  "pattern": "(挂钟|墙钟|wall)[^。；，]{0,10}(不会|没有|并未|不)(增加|增长|上升|提高|变化)",
                  "reason": "与观测相反地否认挂钟时间增长"
                }
              ]
            },
            {
              "id": "option.sleep",
              "title": "方案 B：比较持续计算与 sleep 等待",
              "description": "先做 1,800,000 次整数累加，再 sleep 0.35 秒；分别记录两个阶段的 CPU 时间与挂钟时间（毫秒）。适合研究阻塞等待是否消耗处理器时间。",
              "runtime": "wsl-python",
              "script": "import json, time\nc0 = time.process_time()\nw0 = time.perf_counter()\nacc = 0\nfor i in range(1_800_000):\n    acc += i % 7\nbusy_cpu = (time.process_time() - c0) * 1000.0\nbusy_wall = (time.perf_counter() - w0) * 1000.0\nc1 = time.process_time()\nw1 = time.perf_counter()\ntime.sleep(0.35)\nsleep_cpu = (time.process_time() - c1) * 1000.0\nsleep_wall = (time.perf_counter() - w1) * 1000.0\nvalues = {\"cpu_busy_ms\": round(busy_cpu, 3), \"wall_busy_ms\": round(busy_wall, 3), \"cpu_sleep_ms\": round(sleep_cpu, 3), \"wall_sleep_ms\": round(sleep_wall, 3)}\nprint(json.dumps({\"checksum_busy\": acc, \"sleep_requested_seconds\": 0.35}))\nprint(\"LMS_MEASUREMENTS \" + json.dumps(values))",
              "timeoutMs": 20000,
              "measurements": [
                {
                  "key": "cpu_busy_ms",
                  "label": "忙计算阶段 CPU 时间",
                  "unit": "ms"
                },
                {
                  "key": "wall_busy_ms",
                  "label": "忙计算阶段挂钟时间",
                  "unit": "ms"
                },
                {
                  "key": "cpu_sleep_ms",
                  "label": "sleep 阶段 CPU 时间",
                  "unit": "ms"
                },
                {
                  "key": "wall_sleep_ms",
                  "label": "sleep 阶段挂钟时间",
                  "unit": "ms"
                }
              ],
              "conclusionRubric": [
                {
                  "label": "提到 sleep/等待/阻塞阶段",
                  "any": [
                    "sleep",
                    "休眠",
                    "睡眠",
                    "等待",
                    "阻塞"
                  ]
                },
                {
                  "label": "指出 sleep 期间 CPU 时间极低或几乎不消耗",
                  "any": [
                    "几乎不",
                    "几乎为0",
                    "几乎为 0",
                    "几乎为零",
                    "接近0",
                    "接近 0",
                    "接近零",
                    "不消耗",
                    "不占用",
                    "几乎不消耗",
                    "几乎不占用",
                    "很低",
                    "极低",
                    "很少",
                    "非常低",
                    "远低于",
                    "明显低于",
                    "远小于",
                    "几乎可以忽略",
                    "接近于零",
                    "接近零",
                    "0.0",
                    "仅为",
                    "只有"
                  ]
                },
                {
                  "label": "指出 sleep 期间挂钟时间仍然流逝约 0.35 秒",
                  "any": [
                    "挂钟",
                    "墙钟",
                    "wall",
                    "实际时间",
                    "仍然",
                    "依然",
                    "继续",
                    "照常",
                    "流逝",
                    "耗时",
                    "350",
                    "0.35",
                    "毫秒"
                  ]
                },
                {
                  "label": "与忙计算阶段对比 CPU 占用",
                  "any": [
                    "cpu",
                    "处理器",
                    "计算",
                    "忙",
                    "busy",
                    "消耗",
                    "占用",
                    "对比",
                    "而"
                  ]
                }
              ],
              "conclusionHint": "可围绕“忙计算阶段 CPU 时间与挂钟时间接近；sleep 约 0.35 秒期间挂钟时间照常流逝，但 CPU 时间几乎为 0，说明等待不持续占用处理器”作答。",
              "requiredCitationKeys": [
                "cpu_sleep_ms",
                "wall_sleep_ms"
              ],
              "contradictions": [
                {
                  "pattern": "(sleep|休眠|睡眠|等待)[^。；，]{0,10}(?<!不)(一直|持续|总是|大量|很多|会|仍然)[^。；，]{0,6}(消耗|占用|使用)[^。；，]{0,8}(大量|很多|高|全部)?[^。；，]{0,4}(cpu|处理器)",
                  "reason": "与观测相反地声称 sleep 等待持续消耗大量 CPU"
                },
                {
                  "pattern": "(sleep|休眠|睡眠|等待)[^。；，而但]{0,12}(挂钟|墙钟|实际时间|wall)[^。；，而但却]{0,10}(不|没有|并未|不会)(流逝|增加|增长|变化|继续|前进)",
                  "reason": "与观测相反地否认等待期间挂钟时间流逝"
                }
              ]
            }
          ],
          "conclusionPrompt": "根据你刚刚测得的数值写出结论，说明假设是否被支持，并解释进程状态与两种时间的关系（至少 50 个有效字符，至少引用一个实际测量值）。",
          "conclusionMinLength": 50,
          "toleranceRatio": 0.03,
          "evidenceKind": "inquiry.report",
          "observationKind": "inquiry.observation"
        }
      ]
    }
  ]
});

export default osExperimentsPack;
