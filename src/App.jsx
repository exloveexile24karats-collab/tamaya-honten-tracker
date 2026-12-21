// =============================================================================
// 玉屋本店 台データ推移トラッカー
// 形式（画面・Firebase・PWA）はプラザ2を手本に、エンジンは指示書 §4 の仕様で新規実装。
// このファイルの前半は「純粋なロジック」（パーサー・機種名照合・エンジン）で、
// テスト／バックテスト用に export している。後半が画面（React）。
// =============================================================================
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, ReferenceArea,
} from "recharts";
import { Trash2, Lock, X, ChevronDown, ChevronRight, Star, Flag, Plus, Pencil, ListChecks, RotateCcw } from "lucide-react";
import { storage } from "./storage";

// v0.1.0: 初版（プラザ2の形式＋指示書§4のエンジン＋本店用パーサー）
// v0.2.0: イベントの対象機種を登録できるように。
//   ①イベント名ごとの「いつもの対象機種」（slot-event-targets-v1）
//   ②日付×イベントごとの「その日の対象機種」（slot-date-event-targets-v1、3×3のように毎回違う機種用）
//   予想日の対象機種は🎯で表示し、エンジンに「イベント対象機種」「対象機種があるイベントで対象外」の
//   パターンを追加（効くかどうかは他のパターンと同じく実測で点数化、n<15は0pt）。
// v0.2.1: 機種の選び方をプルダウンに変更（台数の多い順・台数表示・表記ゆれは1つにまとめる）。
//   イベント対象機種・ページの正式名称の両方で使用。新台用に手入力欄も残す。
// v0.2.2: 全体データに「イベントを選んで過去を見る」を追加（プラザ2にあった機能の入れ忘れ）。
//   日別の総差枚・マーク機種・🎯対象機種の結果、機種別／末尾別のイベント日成績。「イベント無し」も選べる。
// v0.3.0: 機種ページをプラザ2と同じ構成に作り直し（v0.1.0で画面を独自に作ってしまい、
//   プラザ2の機能が抜けていたため）。左列：このページのデータ／台番号×日付マトリクス表（イベント複数選択）／
//   設定期待度マトリクス表。右列：差枚グラフ（10/20/30/60日足・全期間・期間指定、イベント・2/7のつく日・
//   店休日の目印）／表示する台番（全選択・全解除・過去の台番）／日別データ＋この日までの差枚推移
//   （7/10/20/30日間）＋この日までの期待度表／台別チャート／〇のつく日／ピックアップ／台同士の相関／
//   総差枚しきい値分析。スマホ表示も全体で見直し（全体データの推移表が潰れていた不具合を修正）。
// v0.3.1: マトリクス表の日付の下に「その日の☆〇の数／判定できた台数」を表示（出る日・出ない日の目安）。
// v0.3.2: 民レポとアナスロのずれチェックを追加。同じ日の両方を、機種ごと（バラエティは台番号ごと）の
//   平均差枚で突き合わせ、1台あたりのずれが大きい日に警告。前後7日の民レポとも比べて、
//   「このアナスロは○日の民レポとぴったり合う＝日付を間違えて貼った可能性」まで出す。
//   実サンプルで確認：同じ日なら1台あたり約9枚のずれ、違う日だと約1,200枚。
// v0.3.3: 「台数が合わない」がいつからいつまでか分かるように、④に全期間の履歴を追加
//   （機種ごとに、合わない期間・台数・アナスロ側の台番号の増減・原因のヒント）。あわせて照合を改善：
//   民レポのバラエティ欄に載っている台番号は機種別の台数から外す（自動で台番号の対応も登録）、
//   稼働なしの台（G数0・差枚0）を民レポが数えていない場合は一致とみなす、
//   「民レポにだけある機種と合わせると台数が合う」組み合わせをヒント表示（例：GOLD＋ゴージャス）。
// v0.3.4: 【不具合修正】バラエティ台の台番号照合で、間違った別名が自動登録されていた
//   （例：615番が民レポではクレア・アナスロでは鉄拳6だった日に「鉄拳6＝クレア」と登録され、
//   鉄拳6の6台がクレアに混ざって8台になった）。本店はバラエティ台の台移動が多く、民レポとアナスロで
//   移動の反映日がずれる・日付を取り違えると、同じ台番号でも別の機種になるため。
//   修正：自動登録は「その日の民レポとアナスロが一致（ずれチェックOK）」「その台の差枚がほぼ同じ」
//   「機種名が似ている」の3つがそろった時だけ。そろわない時は④に「名前が違う台」として表示するだけにする。
//   あわせて、登録済みの別名・台番号の対応のうち名前が似ていない怪しいものを検出して一括削除できるようにした。
// v0.3.5: 「データなしの日」（営業していたがデータが取れない日。例：10/6〜10/8のサイト障害）を登録できるように。
//   店休日とは別扱い：データなしの日をまたぐ「前日→翌日」の組み合わせは学習に使わず、連続（×2連続など）も
//   つなげない。予想日はデータなしの日も飛ばす。グラフには灰色の帯「なし」。キー slot-no-data-days-v1。
// v0.3.6: 「前日→翌日」としてつなげるのは、間の日がすべて店休日の時だけにした（データなし・民レポだけの日・
//   入れ忘れの日をまたがない）。予想日は店休日・データなし・すでに民レポがある日を飛ばす。
//   データなしの印は民レポだけある日にも付けられ、アナスロ（または個別台）を保存した時だけ自動で外れる。
// v0.3.7: 保存したあと、入力欄の日付を「次の日（店休日は飛ばす）」に進めるように（古い順に入力しやすく）。
//   民レポ・アナスロ・個別台すべて。民レポの日付の下にも登録済みかどうかを表示。
//   店休日を選んだ時は、貼り付け欄と保存ボタンをグレーにして入力できないように。
// v0.3.8: 全体データの「機種×日付マトリクス」にもイベントの複数選択を追加（選んだイベントの日だけを並べる。
//   未選択なら直近30日）。日付の文字色でイベントの種類（赤＝強い・緑＝準・黄＝イベント）も表示。
// v0.3.9: アナスロで「G数・差枚・BB・RBが全部0」の台を「データ欠け」として扱う（数字なし＝null）。
//   障害のあとのアナスロでは、民レポには数字がある台が全部0で出ていた（実データで108台。欠けとして扱うと
//   民レポとのずれは1台あたり約6枚＝一致）。0のまま学習すると「差枚0・G数0」と誤学習するため。
//   保存済みの過去データも読み込み時に同じ扱いにする。欠けた台は③個別台データで埋められる。
// v0.3.10: 機種の手入力欄に予測変換（候補）が出なくなっていたのを修正（v0.2.1でプルダウンにした時に候補リストの指定を外していた）。
// v0.3.11: 欠けたアナスロの台を個別台（民レポ）で埋めた日に、④の照合・ずれチェックで「台数が違う」と出ていた
//   不具合を修正。照合ではアナスロの行だけを見ていたので、埋めた台がアナスロ側から消えて見えていた
//   （例：ヴァルヴレイヴ 民レポ20台／アナスロ17台、625・1065・1072が埋めた台）。照合・ずれチェックでは
//   埋めた台（代用）も数える。ただしG数の種類の判定には代用の台を使わない（民レポのG数は総回転数のため）。
//   アナスロが1台も無い日（代用だけの日）は照合しない。
// v0.3.12: アナスロで全部0の台を、民レポを見て「稼働なし（0として数える）」と「データ欠け（数字なし）」に分けるように。
//   v0.3.9では全部0の台を一律に欠け扱いしていたが、終日動かなかった台も全部0になるため、ほとんどの日に
//   「欠け」が出ていた。機種ごとに、0を含めた平均と0を除いた平均のどちらが民レポの平均差枚に近いかで判定
//   （台がすべて0の機種は、民レポで差枚・G数があれば欠け）。民レポが無い日は稼働なしとして扱う。
//   保存はアナスロの数字のまま（0のまま）。判定は表示・照合・エンジンの直前に毎回行う。
// v0.4.0: 10/16の全データ分析（5/1〜10/15）の結果を反映。
//   ①全体データの一番上に「🔮 今日の見通し」：日付を選ぶと、その日のイベント・日付末尾・曜日・🎯対象機種から
//     機種ごとの見通し（過去の勝率を日数に応じて控えめに足したもの）、そのイベントの過去の主役機種
//     （7台以上・8割以上勝ち・平均+1000枚以上）、店の直近3日の出方（上位25%のあとは締め・下位25%のあとは返し）、
//     新台の導入日の成績、機種ごとの直近30日の金合わせ（その機種で相関-0.25以下の時だけ）を表示。
//     数字はすべて民レポから毎回計算（固定値なし）。
//   ②ピックアップの学習パターンを追加（台ピックアップはそのまま。効くかは他と同じく実測で点数化）：
//     前日 同じ機種の中で上位10%／下位10%、前日±3000枚以上、前日のG数の±2000G増減、店の直近3日（上位/下位25%）、
//     機種の直近30日（上位/下位1/3）。バックテスト（ウォークフォワード・全ページ）では
//     S 51.8%→51.2%・E 32.5%→32.3%（☆〇率）でほぼ変わらず＝台選びへの効き目は小さいという分析結果と一致。
// v0.4.1: 10/25のデータ（5/1〜10/24）で見直し。
//   ①グレードの境目を S≥100 / A≥60 / B≥-10 / C≥-60 / D≥-100 / E に変更（旧 S≥60/A≥30/B≥10/C≥-10/D≥-30）。
//     バックテストの翌日勝率（全ページ）：旧 S54.8/A42.7/B42.7/C41.4/D38.8/E36.5 → 新 S57.8/A48.5/B42.3/C39.0/D37.6/E33.1。
//     マイジャグ 新 S61.4〜E29.4、その他ジャグラー 新 S56.1〜E35.0、カバネリ 新 S49.1。
//   ②喰種・SAO2のピックアップに「参考表示」（点数で勝率の差がほぼ出ていないため。PICKUP_RELIABILITY）。
//   ③台ごとに「設定っぽさ」（0〜100）と🔥入ってそう・💤見切り。初当たり（機種平均に向けて縮める）・その台のいつもより
//     粘られたか・差枚の機種内の位置の平均。回転数そのものは「よく座られる台」が毎回同じ（前半→後半の相関0.9）で
//     設定と関係がないため、その台のいつもの回転数と比べた値を使う。マイジャグで下位1/5はRB 1/418・上位1/5は1/278。
//     ※この点数でも「どの台に入るか」は予想できなかった（AUC 0.50）。日・機種の見方の材料として表示。
//   ④今日の見通しに「機種の勢い」（直近30日×0.4・直近3日×0.2）を追加。毎日1位の機種の勝率 55.5%→56.6%、
//     上位3機種 50.0%→52.1%（ウォークフォワード）。
// v0.4.2: 【不具合修正】アナスロのエラーで「差枚はあるがG数が空」の台（10/23は72台）を、③個別台で埋められなかった
//   （アナスロ登録済みとみなして保存を飛ばしていた）。G数が空の台は全部0の台と同じく個別台で置き換える。
//   アナスロ保存時にG数が空の台があれば、機種ごとの台数と「③個別台で埋めて」という警告を出す。
// v0.4.3: ③個別台で、1台だけの機種（バラエティ）のページの形（「617番台」＋機種・差枚・G数・出率＋BB・RB）も読めるように。
//   何台分続けて貼ってもよく、台ごとに機種名を持つ。
// v0.4.4: 店が1週間ごと（月曜切り替え）にオススメ機種を変えている形をデータで確認したので反映。
//   「週の回され方」＝その週の月曜から前日までの、機種の平均G÷店全体の平均G（機種のいつもと日の全体を差し引く）。
//   同じ機種・同じ週の中の似かたは月曜始まりが最大（回され方0.40・平均差枚0.08、ばらばらなら0.02）。
//   月火で上位20%の機種は水〜日の勝率がいつもより+3.5%（下位20%は-2.4%、前半後半とも同じ。区切りを土曜にすると差は消える）。
//   ①今日の見通しに🔄（今週よく回されている）を表示し、見通しに+3.5%（下位は-2.4%）。
//   ②ピックアップの学習パターン「今週いつもより回されている／いない」を追加（バックテストAUC 0.580→0.581とわずか。
//     オススメの週は機種の台がまとめて上がる形で、台の順位はつかないため）。
// v0.4.5: 店のオススメ機種（1週間ごと・月曜〜日曜）を共通設定で登録できるように（キー slot-week-recommends-v1）。
//   見通しに⭐（登録週の実績で上乗せ、実績が少ないうちは+5%）、ピックアップに学習パターン「店のオススメ機種」。
//   共通設定には、その週のデータから見た🔄よく回されている機種をタップで追加できる候補として表示。
//   🔄の表示に「月曜から○日分」を追加（週の初めほど判定材料が少ないため）。エクスポート／インポートにも追加。
// v0.4.6: ピックアップのランクを「予想勝率」（機種の今日の見通し＋台の点数×0.0005）で付けるように。
//   バックテスト（6/12〜10/26・ウォークフォワード）：全体 S61/A47/B44/C41/D38/E32%（台の点数だけ S56/A46/B42/C39/D37/E33%）。
//   マイジャグ S63〜E29%、その他ジャグラー S59〜E33%。喰種・SAO2はSが付かない（今の材料では勝ちやすいと言えないため）。
//   並び順も予想勝率の順。台の点数（pt）と「台の点数だけならのランク」も残して表示。
// v0.4.7: ピックアップの理由の言葉を直した（「当日」「翌日」が同じ予想日を指していて分かりにくかったため）。
//   「前日」＝データの最後の日、「予想日」＝予想する日にそろえ、理由に[日]（日・機種の材料）／[台]（台の材料）を付けた。
//   日の材料が重なって点数が膨らむ件は、予想勝率のランクでは機種の見通しが主で、台の点数は×0.05%なので影響が小さい
//   （台だけの点数にしても S63〜E31%と同程度。台だけの点数の機種内AUCは0.506）。計算は変えていない。
// v0.4.8: 設定っぽさの初当たりを、カバネリ・モンキーターンはRBだけで計算（BBはAT中の当たりも入り差枚との相関0.91〜0.93、
//   RBは0.28〜0.45で初当たりに近い）。SAO2はBBに初当たりとST中のスナイパーチャンスが混ざるため今のまま。
// v0.4.9: 別のClaudeの引き継ぎメモv2（10/28）を確認して反映（ばらつき係数cとSAO2の候補は手元のデータでも再現：
//   c＝カバネリ0.57・喰種0.50・モンキー0.61、SAO2のAUC 0.579）。
//   ①カバネリ・喰種・モンキーの設定っぽさを「初当たり（RB）のz」と「設定4以上の見込み%」に置き換え（SETTING_Z_PARAMS）。
//     喰種のRBはCZ回数。民レポの代用データは総回転なので通常時に換算（×ratio）。事前の見込みは強い日20%・普通の日10%（仮）。
//   ②全体データに「📱 昼の見極め」：機種・G数・初当たり回数から設定4以上の見込みと「見切り候補」をその場で計算。
//   ③SAO2の追跡：強い日の予想で、前回の強い日に差枚上位1/4だった台に🔍印（ランクは変えない。強い日10回分で確かめる）。
// v0.4.10: 引き継ぎメモv3（10/28）を手元で再現してから反映（LightGBM 52.2%・線形版52.5%とも一致）。
//   ①今日の見通しを「学習モデル」（線形版＝Ridge、buildLinearOutlook）に置き換え。係数は固定せず前日までの民レポで毎回学び直す。
//     同じ124日で比べて毎日1位の機種の勝率（5台以上）：旧方式49.1%（後半46.9）→アプリ版52.3%（前半52.7／後半51.9）。3〜4台を含めると58.1%（旧57.8%）。
//     ピックアップの予想勝率もこの数字を使う（台のランク S62/A50/B44/C41/D38/E33%、旧 S62/A50/B43/C41/D38/E32%）。
//     ⭐店のオススメ（登録）だけはモデルに入っていないので上乗せ。旧方式の数字は「旧」として表示、内訳は参考に残す。
//   ②強い日（8・2）は北斗・吉宗に💪（強い日に初当たりが良くなるAT機。北斗+6.2%・吉宗+5.2%、前半後半とも同じ向き）。
// v0.4.11: 全体データに「🎨 スプレッドシートに色付け」。全ページのピックアップのランク（台番・ランク・予想勝率・機種）をタブ区切りで書き出し、
//   スプレッドシートの「ランク」タブに貼って Apps Script（SHEET_COLOR_SCRIPT）で配置図の台番のマスに色だけつける（S赤・Aオレンジ・B黄・C緑・D水色・E灰）。
// v0.4.12: 「🎨 スプレッドシートに色付け」を共通設定の一番上に移動（ロック中でも使える。書き出すだけでデータは変えないため）。
// v0.4.13: ピックアップの参考表示（PICKUP_RELIABILITY）を10/28の全11ページのバックテストで更新。北斗・乙女・VVV2・獣王・モンキー・VVVを追加。
// v0.4.14: ページ（タブ）の並び順を変えられるように。共通設定（解除後）の「📑 ページの並び順」で▲▼、各ページの編集欄に「◀ 左へ／右へ ▶」。
// v0.4.15: 共通設定の⭐カードに「🔮 今週のおすすめ予想」。月曜〜前日の回され方（機種のいつも比）の順に並べ、✓でオススメ確定（weekRecommends に登録、もう一度で取り消し）。
//   イベント対象の日・強い日は週平均から外し（対象機種はその日約4%多く回されるため）、🎯対象日を理由として表示。
//   11/6の再検証：週の回され方上位20%→水〜日の勝率は前日までのデータだけだと+0.9〜1.2pt（以前の+3.5%は全期間の平均と比べていたため大きく出ていた）。
// v0.4.16: 新台開放の台番検出（指示書 12/8）。入れ替えの日から消えたままの台番を findNewMachineSlots で探し、
//   新台開放の日だけ 🆕・S・予想勝率70%。共通設定に「🆕 新台開放」カード（開放待ちの間は台番だけ）、今日の見通しの一番上に別枠、
//   スプレッドシートの書き出しにも S で入れる（重なったら新台を優先）。行数が直近14日の中央値×0.85未満の日（10/6・12/2など）は使わない。
// v0.4.17: 12/14の解析（5/1〜12/13、10/27以降で答え合わせ）を反映。
//   ①予想勝率の台の点数の重み 0.0005→0.0001、ランクの境界を S≥56.5/A≥48/B≥43/C≥39/D≥33% に決め直し（同じ日・同じ機種の中の点数のAUCはどの期間も0.50。重み0〜0.0001でランクのAUCは同じか良い）。
//   ②SAO2の🔍（前回の強い日の上位台）を外した（新期間9回：41% vs 40%で再現せず）。
//   ③💪の説明を更新：北斗は新期間も強い日57%・初当たり+10%、吉宗は勝率は上がるが初当たりの差は新期間で消えた。
// v0.4.18: 12/15のイベント解析を反映。①今日の見通しのイベント欄に「🔥 全台系になりやすい機種」（zenFavorites、そのイベントの過去の全台系率の上位3機種）。
//   8のつく日は前日までで1位を選ぶと勝率69%・全台系50%。②ゾロ目の日（勇者たまピー）に「🎲 ジャグラー系が上がる」の注意書き。
// v0.4.19: ①ピックアップの並び順を「機種の見通し → 同じ機種の中では前3日の凹み順」に。📉凹み／📈好調の印と前3日の差枚を表示（ランクは変えない）。
//   ②今日の見通しのイベント欄に「🎰 ジャグラーの日／締める日」（jugglerCharacter、強い日を除いてほかの普通の日と比べ±5pt以上の時）。玉ピーカードの日は前日に出た台を下げる注意。
//   ③通算成績が機種内1位の台に🏅（100日以上・勝率が機種平均より+5pt以上・平均プラス）。ランクには入れない。
// v0.4.20: 色付けスクリプト（SHEET_COLOR_SCRIPT）を11/30の見やすい色版に合わせた（S濃い青・A水色・B薄緑・C色なし・D/E灰。文字色も変える）。
// v0.4.21: 12/17の実装指示書を、12/15エクスポートで手元確認して再現したものだけ入れた。
//   ①見通しの学習モデルを新しい材料に（buildLinearOutlook2、alpha=100）。毎日1位の勝率は日ごとの平均で+0.9pt（指示書の+2.35ptより小さい）
//   ②SS（新台開放初日・8のつく日の全台系率1位・アクキー×マイジャグ）とランクの境目（B42/C35/D26%）。台の補正 slotAdjOf（粘られ凹み・SAO2前5日・6連敗+など）
//   ③ピックアップの印（🔥📉粘られ凹み・🎯前5日中盤・⚠️凹み避け・🔥6連敗+・⚠️昨日誤爆・⚠️即ヤメ勝）と並び順（SAO2は前5日の真ん中寄り）
//   ④今週のおすすめ予想を「直近30日の中央値比」に、🔁2週前候補　⑤マトリクス表に💎・⚡　⑥見通しに1行メモ・SS欄
//   入れなかったもの：ジャグラー列角・8の日の全台系率0.35以上の上乗せ・AT好調の減点（再現せず）、RB初当たり系の💎（差が無い）
// v0.4.22: 12/17の指示書（グラビ第5〜8弾）を12/17エクスポートで手元確認して入れた。
//   ①見通しモデルの2行修正（mom30/mom3は全過去日の素平均から、イベント無しの日の全台系率、曜日フラグは普通の日だけ）：毎日1位 日ごと平均 51.1→52.2%、全台まとめ 52.7→53.9%
//   ②同じ機種の中の★本命／▽後回し（computeSeatTier）：並び順・印・「🎯★本命」の1行・書き出しの「狙い」列。スプレッドシートは★太字・▽灰色の字（罫線は触らない）
//   ③見通しの⚡1台爆裂型、「昨日AT寄り→ジャグラーの強いイベント」の1行メモ
//   ④共通設定の色付けスクリプトを、持ち主が使っている「ランク × 自分の予想」版（SS・狙い対応）に差し替え
//   入れなかったもの：隠れ週オススメ上位15%の+2.5pt（10/27以降は−0.7pt）、強い日AT C/D/Eの+2.0pt（勝率のAUCが変わらない）、薄勝ちベース型（+1.2ptで偶然の範囲）、沖ドキ系の本命・後回し（偶然の範囲）
// v0.4.23: グラビ第9〜11弾（12/17）を12/17エクスポートで手元確認して入れた。
//   ①★本命に「3*3隣スライド」（AT＋ジャグラー）、▽後回しに「今月出しすぎ」（AT）。強い日の列角の機種端は🎯印だけ（★にすると偶然の範囲）
//   ②見通しのメモ：🟢狙える／🔴回収気味の低抽選日、ジャグラーを狙う弱いイベント、強い日×昨日ジャグラー大きく出た
//   ③抽選が少ない日だけ、今週よく回されている上位15%（✓なし）に🔥
//   入れなかったもの：低抽選日のSAO2注意（強い日も−438枚で、差が期間でそろわない）、月間の粗利ペースのメモ（7か月だけで確かめられない）
// v0.4.24: グラビ12/21の回答を12/21エクスポート（〜12/20）で手元確認して入れた。
//   ①カバネリ・VVV2・喰種・SAO2・乙女5は予想勝率の上限を47.9%（Bまで。S・Aを出さない）　②AT ★★超本命（前3日・前5日ともに粘られ凹み）、SAO2の★はW中盤だけ
//   ③配置図を持ち主のスプレッドシート（506台）に合わせた　④新台開放から3日目のメモ　⑤スプレッドシートで★★超本命は太字＋下線
//   入れなかったもの：グラビ案A（0.45倍圧縮。Aの勝率・AUCが再現せず）、最多台数（最長連番）の新台👑（開放日 68% 対 70%で差なし）、増台初日の自動検出（台数の増減がデータ欠けと区別できず、56件で平均36.6%）、強い日の列角の機種端の★化（★でない台だけ +2.7pt・−0.3〜+6.2）
// v0.4.25: グラビ12/22（Phase 15〜20）を12/21エクスポートで手元確認して入れた。
//   ①ジャグラーの★本命／▽後回しを増やした（★2日続けて凹み粘り・6台以上の6連敗・昨日大凹み粘り、▽昨日中勝ち・2週間あまり回されていない）、📍通路側の角
//   ②沖ドキ系にも★本命／▽後回し（前日1日）　③カバネリの4連敗以上を★、トリプル粘られ凹みは🔥★★
//   ④低抽選日を🟢／🔴／⚪の3つに（🔴は回収の目印がある日だけ）、隠れ強イベント・5のつく日×土日・ジャグラー向けイベントのメモ、新台4日目のメモ　⑤見通しに🧊今週あまり回されていない機種
//   入れなかったもの：ジャグラーの★★、昨日+2000枚の▽、強い日のリアル列角、おすすめ週の昨日大凹み粘り、2台バラエティ、ミニ島の少数台（機種の違いと区別できない）、新台の初強日
// v0.4.26: グラビ12/22（Phase 22〜25）を12/21エクスポートで手元確認して入れた。
//   ①ジャグラー★に「前21日の差枚ワースト20%」　②主力ATの★（前3日粘られ凹み）で前30日もワースト20%なら★★　③メモ：3*3はマイジャグ、イベントなしの日のジャグラー・ゴッド注意
//   入れなかったもの：AT早見切りちょい勝ちの▽、弱点4ATの単発大凹みの▽、SAO2強日スライド、5の日北斗、アクキーVVV2（5回で逆向き）、2の日沖ドキゴージャス、週の爆発リズム（火曜未爆発は前半+9/後半−5、土日未爆発も+3でむしろ高い）、ランクへのイベント補正（同じデータで選んだ補正なので予想日より前だけで確かめられない）
// v0.4.27: スプレッドシートの色付けで、ランクC〜Eの色を灰→薄い水色（#d0ebff）に。自分の予想（避けたい＝濃い青）はそのまま
export const APP_VERSION = "0.4.27";
const UNLOCK_PIN = "5246";

// ---- 保存キー（指示書 §4-4）----
export const KEYS = {
  pages: "slot-pages-v1",
  eventNames: "slot-event-names-v1",
  strong: "slot-strong-events-v1",
  semi: "slot-semi-events-v1",
  closed: "slot-closed-days-v1",
  dateEvent: "slot-date-event-map-v1",
  undo: "slot-undo-history-v1",
  // 本店で追加：機種名の別名・台番号→機種の対応・機種ごとのG数の種類
  aliases: "slot-model-aliases-v1",
  noModel: "slot-no-model-map-v1",
  gtype: "slot-model-gtype-v1",
  eventTargets: "slot-event-targets-v1", // { イベント名: [機種名...] }（いつも同じ対象機種）
  dateEventTargets: "slot-date-event-targets-v1", // { 日付: { イベント名: [機種名...] } }（その日の対象機種）
  noData: "slot-no-data-days-v1", // [{ date }] 営業していたがデータが取れない日（v0.3.5）
  weekRec: "slot-week-recommends-v1", // { 週の月曜: [機種名...] } 店のオススメ機種（1週間ごと・v0.4.5）
};
export const RAW_PREFIX = "slot-raw-fulltable-v1:week:";
export const RAW_INDEX = "slot-raw-fulltable-index-v1";
export const OVR_PREFIX = "slot-overall-summary-v1:week:";
export const OVR_INDEX = "slot-overall-summary-index-v1";

// ---- 確率表（対象機種が決まったらここに追加）----
// type "A"  : ボーナス機。bb/rb の各設定の分母（1/X の X）。尤度は BB回数・RB回数のポアソン。
// type "AT" : AT機。hit = 設定別の初当たり分母、count = アナスロのどの列を初当たり回数とみなすか（"bb" | "rb" | "bbrb"）。
// キーは機種名（表記ゆれは自動で吸収）。登録が無い機種は「暫定読み取り（店内の合算確率の順位）」で動く。
export const SETTING_PROFILES = {
  // 例）"マイジャグラーV": { type: "A", settings: [1,2,3,4,5,6], big: [273.1,270.8,266.4,254.0,240.1,229.1], reg: [409.6,385.5,336.1,290.0,268.6,229.1] },
};

// =============================================================================
// 日付ユーティリティ（タイムゾーンの影響を受けないよう UTC で計算）
// =============================================================================
export function addDays(d, n) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
export function dayGap(a, b) { return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000); }
export function weekdayOf(d) {
  return new Date(`${d}T00:00:00Z`).getUTCDay();
}
export function weekStartOf(d) {
  const wd = weekdayOf(d);
  return addDays(d, wd === 0 ? -6 : 1 - wd);
}
export function nextOpenDate(d, closedSet, noDataSet) {
  let x = addDays(d, 1);
  for (let i = 0; i < 60 && ((closedSet && closedSet.has(x)) || (noDataSet && noDataSet.has(x))); i++) x = addDays(x, 1);
  return x;
}
// a と b（a<b）の間に「データなしの日」があるか
export function hasNoDataBetween(a, b, noDataSet) {
  if (!noDataSet || !noDataSet.size) return false;
  for (let x = addDays(a, 1); x < b; x = addDays(x, 1)) if (noDataSet.has(x)) return true;
  return false;
}
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const WD = ["日", "月", "火", "水", "木", "金", "土"];
function md(d) {
  return `${parseInt(d.slice(5, 7), 10)}/${parseInt(d.slice(8, 10), 10)}`;
}

// =============================================================================
// 数値パース
// =============================================================================
function toAsciiMinus(s) {
  return String(s).replace(/[−－‐‑–—]/g, "-");
}
export function parseIntLoose(s) {
  if (s === null || s === undefined) return null;
  const t = toAsciiMinus(String(s).normalize("NFKC")).replace(/[,\s]/g, "");
  if (!/^[+-]?\d+$/.test(t)) return null;
  return parseInt(t, 10);
}
function parsePct(s) {
  if (s === null || s === undefined) return null;
  const t = toAsciiMinus(String(s).normalize("NFKC")).replace(/[%\s,]/g, "");
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  return parseFloat(t);
}

// =============================================================================
// 機種名の照合（指示書 §4-5 modelNamesMatch）
// NFKC → 空白除去 → （読みがな等の）括弧書き除去 → 記号統一 → 接頭辞除去（繰り返し）→ 小文字化
// 例: 「Lパチスロ革命機ヴァルヴレイヴ」=「革命機ヴァルヴレイヴ」、
//     「スマスロ 甲鉄城のカバネリ 海門決戦」=「甲鉄城のカバネリ 海門(うなと)決戦」
// =============================================================================
export function normalizeModelName(name) {
  let s = String(name || "").normalize("NFKC");
  s = s.replace(/\s+/g, "");
  s = s.replace(/[(（][^)）]*[)）]/g, "");
  s = s.replace(/[〜～~]/g, "~").replace(/[‐‑–—−―]/g, "-");
  for (let k = 0; k < 5; k++) {
    const before = s;
    s = s.replace(/^(スマスロ|パチスロ|スロット|L(?=[^a-z]))/, "");
    if (s === before) break;
  }
  return s.toLowerCase();
}
// aliases: { 正規化名: 正式名称（民レポ側の表記） }
export function makeResolver(aliases) {
  const a = aliases || {};
  return (name) => {
    const n = normalizeModelName(name);
    return a[n] ? normalizeModelName(a[n]) : n;
  };
}
export function modelNamesMatch(x, y, resolve) {
  if (!x || !y) return false;
  const r = resolve || normalizeModelName;
  return r(x) === r(y);
}
// 台番号→機種の上書き（アナスロが2機種を1つの名前でまとめて表示する場合用。例: 沖ドキGOLD/ゴージャス）。
// 覚えた時点のアナスロ表記（anasloName）と今の表記が同じ時だけ上書きする
// ＝新台入れ替えで別機種になったら自動で無効になる。
export function effectiveModelName(row, noModelMap) {
  const o = noModelMap && noModelMap[row.no];
  if (o && o.model && (!o.anasloName || normalizeModelName(o.anasloName) === normalizeModelName(row.m))) return o.model;
  return row.m;
}

// =============================================================================
// パーサー（指示書 §5：本店のサンプルで確認済みの形式）
// =============================================================================
// 民レポ：機種別（見出しが15行ごとに繰り返す）→「バラエティ（1台設置機種）」（機種/台番/差枚/G数/出率）→「末尾別データ」
// 末尾別の「-」は「マイナスで数値非表示」なので、差枚は null＋hiddenNegative、出率は null（不明）として持つ。
export function parseOverallSummary(text) {
  const lines = String(text || "").split(/\r?\n/);
  let mode = "model";
  let pending = "";
  const modelRows = [];
  const digitRows = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cols = raw.split("\t").map((c) => c.trim());
    const nf = line.normalize("NFKC");
    if (nf.includes("バラエティ") && nf.includes("1台")) { mode = "variety"; pending = ""; continue; }
    if (nf === "末尾別データ") { mode = "digit"; pending = ""; continue; }
    if (cols[0] === "機種" && cols[1] === "台番") { mode = "variety"; continue; }
    if (cols[0] === "機種" && cols[1] === "平均差枚") { mode = "model"; continue; }
    if (cols[0] === "末尾" && cols[1] === "平均差枚") { mode = "digit"; continue; }
    if (cols.filter((c) => c !== "").length < 4) { pending += line; continue; } // 例: 「ゾロ目」の行が折り返し
    const name = (pending + cols[0]).trim();
    pending = "";
    if (!name) continue;
    if (mode === "variety") {
      const no = parseIntLoose(cols[1]);
      if (no === null) continue;
      modelRows.push({
        name, no, isVariety: true, total: 1, wins: null,
        avgSada: parseIntLoose(cols[2]), hiddenNegative: cols[2] === "-",
        avgGsu: parseIntLoose(cols[3]), shutsu: parsePct(cols[4]),
      });
      continue;
    }
    const win = cols[3] ? cols[3].normalize("NFKC").match(/(\d+)\s*\/\s*(\d+)/) : null;
    const row = {
      name, isVariety: false,
      avgSada: parseIntLoose(cols[1]), hiddenNegative: cols[1] === "-",
      avgGsu: parseIntLoose(cols[2]),
      wins: win ? parseInt(win[1], 10) : null,
      total: win ? parseInt(win[2], 10) : null,
      shutsu: parsePct(cols[4]),
    };
    if (row.avgGsu === null && row.total === null) continue;
    (mode === "digit" ? digitRows : modelRows).push(row);
  }
  return { modelRows, digitRows };
}

// アナスロ：機種名/台番号/G数/差枚/BB/RB/合成/BB確率/RB確率（後ろに空の列・空の行が大量にある）。
// 「平均」行は除外。G数は機種により「通常時」か「総回転数」か違う（同じ日の民レポと比べて自動判定）。
// アナスロで全部0（G数・差枚・BB・RB）の台。終日動かなかった台（稼働なし）と、障害などのデータ欠けの両方がある。
// v0.3.9〜0.3.11で数字なし（null）として保存した台も同じ扱い。
// v0.4.2：アナスロのエラーで「差枚はあるがG数が空」の台。個別台（民レポ）で埋められるようにする
export const isNoGRow = (r) => r.src !== "m" && (r.g === null || r.g === undefined) && r.s !== null && r.s !== undefined;
export const isFillableRow = (r) => isBlankRow(r) || isNoGRow(r);
export const isBlankRow = (r) => r.src !== "m" && ((r.g === null && r.s === null) || (!r.g && !r.s && !r.bb && !r.rb));
const asIdle = (r) => ({ ...r, g: 0, s: 0, bb: 0, rb: 0, idle: true });
const asMissing = (r) => ({ ...r, g: null, s: null, bb: null, rb: null, missing: true });
// 民レポを見て、全部0の台を「稼働なし（0）」か「欠け（null）」に分ける。民レポが無ければ全部「稼働なし」。
// rows は em（照合用の機種名）付き。
export function classifyBlankRows(rows, overall, resolve) {
  if (!rows.some(isBlankRow)) return rows;
  if (!overall) return rows.map((r) => (isBlankRow(r) ? asIdle(r) : r));
  const variety = new Map(overall.modelRows.filter((r) => r.isVariety).map((r) => [r.no, r]));
  const modelRow = new Map(overall.modelRows.filter((r) => !r.isVariety).map((r) => [resolve(r.name), r]));
  const played = (m) => m && ((m.avgSada !== null && Math.abs(m.avgSada) > 30) || (m.avgGsu || 0) > 100 || m.hiddenNegative);
  const groups = new Map();
  rows.forEach((r) => { if (variety.has(r.no)) return; const k = resolve(r.em || r.m); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const missingNos = new Set();
  groups.forEach((rs, k) => {
    const z = rs.filter(isBlankRow);
    if (!z.length) return;
    const m = modelRow.get(k);
    if (!m || m.avgSada === null) return; // 民レポで比べられない → 稼働なし
    const nz = rs.filter((r) => !isBlankRow(r) && r.s !== null);
    if (m.total === nz.length) return; // 民レポがその台を数えていない＝動いていない
    if (!nz.length) { if (played(m)) z.forEach((r) => missingNos.add(r.no)); return; }
    const sum = nz.reduce((a, r) => a + r.s, 0);
    const a0 = sum / (nz.length + z.length), a1 = sum / nz.length;
    if (Math.abs(a1 - m.avgSada) < Math.abs(a0 - m.avgSada)) z.forEach((r) => missingNos.add(r.no));
  });
  rows.forEach((r) => { if (isBlankRow(r) && variety.has(r.no) && played(variety.get(r.no))) missingNos.add(r.no); });
  return rows.map((r) => (isBlankRow(r) ? (missingNos.has(r.no) ? asMissing(r) : asIdle(r)) : r));
}
// 民レポとの照合用：アナスロの行＋欠けを埋めた代用（個別台）の行。アナスロが1台も無い日は照合しない（空）。
export function reconRows(day, noModelMap, overall, resolve) {
  const all = unpackDay(day);
  if (!all.some((x) => x.src !== "m")) return [];
  const rows = all.map((x) => ({ ...x, em: effectiveModelName(x, noModelMap) }));
  return classifyBlankRows(rows, overall, resolve || normalizeModelName);
}
export function parseAnaslo(text) {
  const rows = [];
  const seen = new Set();
  const dupNos = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cols = raw.split("\t").map((c) => c.trim());
    if (cols.length < 6) continue;
    if (cols[0] === "機種名" || cols[1] === "平均") continue;
    const no = parseIntLoose(cols[1]);
    if (no === null || !cols[0]) continue;
    if (seen.has(no)) dupNos.push(no);
    seen.add(no);
    rows.push({ m: cols[0], no, g: parseIntLoose(cols[2]), s: parseIntLoose(cols[3]), bb: parseIntLoose(cols[4]), rb: parseIntLoose(cols[5]) });
  }
  return { rows, dupNos };
}

// 民レポ個別台：先頭の「<機種名> データ一覧」から機種名を自動判定。台番/差枚/G数/出率/BB/RB/…
export function parseMinRepoIndividual(text) {
  let model = null;
  const rows = [];
  // v0.4.3：1台だけの機種（バラエティ）のページの形にも対応
  //   617番台 / 機種 差枚 G数 出率 / 機種名 差枚 G数 出率 / BB RB 合成 BB率 RB率 / BB RB …（何台分続けて貼ってもよい）
  let single = null; // { no, step, row }
  const flushSingle = () => { if (single && single.row) rows.push(single.row); single = null; };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cols = raw.split("\t").map((c) => c.trim());
    const ban = line.match(/^(\d+)\s*番台$/);
    if (ban) { flushSingle(); single = { no: parseInt(ban[1], 10), step: "head", row: null }; continue; }
    if (single) {
      if (cols[0] === "機種") { single.step = "main"; continue; }
      if (cols[0] === "BB" && cols[1] === "RB") { single.step = "bonus"; continue; }
      if (single.step === "main" && cols.length >= 3) {
        const name = cols[0];
        single.row = { no: single.no, m: name, s: parseIntLoose(cols[1]), g: parseIntLoose(cols[2]), shutsu: parsePct(cols[3]), bb: null, rb: null };
        if (!model) model = name;
        continue;
      }
      if (single.step === "bonus" && single.row && cols.length >= 2) {
        single.row.bb = parseIntLoose(cols[0]); single.row.rb = parseIntLoose(cols[1]);
        flushSingle();
        continue;
      }
      continue;
    }
    if (cols.length < 6) {
      const m = line.match(/^(.*?)[\s　]*データ一覧$/);
      if (m && !model) model = m[1].trim();
      continue;
    }
    if (cols[0] === "台番" || cols[0] === "平均") continue;
    const no = parseIntLoose(cols[0]);
    if (no === null) continue;
    rows.push({ no, s: parseIntLoose(cols[1]), g: parseIntLoose(cols[2]), shutsu: parsePct(cols[3]), bb: parseIntLoose(cols[4]), rb: parseIntLoose(cols[5]) });
  }
  flushSingle();
  return { model, rows };
}

// アナスロ1日分を保存用に圧縮（機種名を重複させない）。1週間分で約0.1MB程度。
// row: { m: 機種名, no, g, s, bb, rb, src: "a"(アナスロ) | "m"(民レポ個別台の代用) }
export function packDay(rows) {
  const models = [];
  const idx = new Map();
  const packed = rows.map((r) => {
    if (!idx.has(r.m)) { idx.set(r.m, models.length); models.push(r.m); }
    return [idx.get(r.m), r.no, r.g, r.s, r.bb, r.rb, r.src === "m" ? 1 : 0];
  });
  return { models, rows: packed };
}
export function unpackDay(day) {
  if (!day || !Array.isArray(day.rows)) return [];
  return day.rows.map(([mi, no, g, s, bb, rb, src]) => ({ m: day.models[mi], no, g, s, bb, rb, src: src ? "m" : "a" }));
}
export function fingerprintRows(rows) {
  return [...rows].sort((a, b) => a.no - b.no).map((r) => `${r.no}:${r.s}:${r.g}:${r.bb}:${r.rb}`).join("|");
}

// 民レポ（機種別サマリー）のマーク：☆◎◯▲（バラエティは勝率が無いので出率だけで判定）
export function classifyMinRepoMark(row) {
  if (!row || row.shutsu === null || row.shutsu === undefined) return null;
  if (row.isVariety) {
    if (row.shutsu >= 110) return "▲";
    if (row.shutsu >= 105) return "◯";
    return null;
  }
  if (!row.total || row.total < 2) return null;
  if (row.avgGsu === null || row.avgGsu < 3000) return null;
  if (row.wins === null) return null;
  const wr = row.wins / row.total;
  if (row.shutsu >= 110 && wr >= 1) return "☆";
  if (row.shutsu >= 110 && wr >= 0.8) return "◎";
  if (row.shutsu >= 105 && wr >= 0.8) return "◯";
  if (row.shutsu >= 110) return "▲";
  return null;
}

// 差枚と出率から総G数を逆算（出率が100%付近は誤差が大きいので |denom|<0.003 は推定しない）
export function estimateGsuFromSadaAndShutsu(sada, shutsu) {
  if (sada === null || sada === undefined || shutsu === null || shutsu === undefined) return null;
  const denom = 3 * (shutsu / 100 - 1);
  if (Math.abs(denom) < 0.003) return null;
  const est = sada / denom;
  if (!Number.isFinite(est) || est <= 0 || est > 50000) return null;
  return Math.round(est);
}

// =============================================================================
// 同じ日の民レポ×アナスロ照合：機種名の自動照合候補・バラエティの台番号一致・G数の種類判定
// =============================================================================
// v0.3.3: 台数が合わない原因をできるだけ自動で切り分ける。
//  ・民レポのバラエティ欄に載っている台番号は、機種別の台数から外して数える
//    （アナスロでは多台数の機種と同じ名前でも、民レポでは別機種の1台設置として載る台がある）
//  ・稼働なし（G数0・差枚0）の台は民レポが数えないことがあるので、それで台数が合えば「一致」とみなす
//  ・合わない時は、民レポにだけある機種で台数の差を埋められる組み合わせ（例：GOLD 18台＝GOLD 11台＋ゴージャス 7台）をヒントに出す
export const isIdleRow = (r) => !(r.g > 0) && !r.s;
// 機種名が似ているか（正規化した名前の最長共通部分が3文字以上かつ短い方の4割以上、または包含）
export function namesSimilar(a, b) {
  const x = normalizeModelName(a).replace(/[’'"]/g, ""), y = normalizeModelName(b).replace(/[’'"]/g, "");
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  let best = 0;
  const prev = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let diag = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j];
      prev[j] = x[i - 1] === y[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best >= 3 && best >= 0.4 * Math.min(x.length, y.length);
}
const sadaClose = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && Math.abs(a - b) <= Math.max(30, Math.abs(b) * 0.03);
export function reconcileSameDay(overall, anasloRows, resolve) {
  const res = { matched: [], suggestions: [], varietyAliases: [], varietyNoMaps: [], varietyConflicts: [], countMismatch: [], minrepoOnly: [], anasloOnly: [], gtypes: [] };
  if (!overall || !anasloRows || anasloRows.length === 0) return res;
  const nameCount = new Map();
  anasloRows.forEach((r) => { const k = resolve(r.em || r.m); nameCount.set(k, (nameCount.get(k) || 0) + 1); });
  const varietyNos = new Set(overall.modelRows.filter((r) => r.isVariety).map((r) => r.no));
  const groups = new Map();
  anasloRows.forEach((r) => {
    if (varietyNos.has(r.no)) return; // バラエティ欄の台は機種別の台数に入れない
    const k = resolve(r.em || r.m);
    if (!groups.has(k)) groups.set(k, { key: k, name: r.em || r.m, rows: [] });
    groups.get(k).rows.push(r);
  });
  const byNo = new Map(anasloRows.map((r) => [r.no, r]));
  const avg = (arr, f) => {
    const v = arr.map(f).filter((x) => x !== null && x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const usedGroups = new Set();
  const unmatchedMinrepo = [];
  overall.modelRows.forEach((row) => {
    if (row.isVariety) {
      const a = byNo.get(row.no);
      if (!a) { res.minrepoOnly.push(row); return; }
      const ak = resolve(a.em || a.m);
      const same = sadaClose(a.s, row.avgSada);
      if (ak !== resolve(row.name)) {
        // 自動登録は「差枚がほぼ同じ（同じ台の同じ日）」かつ「名前が似ている」時だけ。
        // 台移動の反映日のずれ・日付の取り違えで、同じ台番号に別機種が入っていることがあるため。
        if (same && namesSimilar(a.em || a.m, row.name)) {
          // アナスロでその名前の台が1台だけなら機種名の別名、複数台あるなら台番号で振り分け
          if ((nameCount.get(ak) || 0) <= 1) res.varietyAliases.push({ anasloName: a.em || a.m, minrepoName: row.name, no: row.no });
          else res.varietyNoMaps.push({ no: row.no, model: row.name, anasloName: a.m });
        } else res.varietyConflicts.push({ no: row.no, minrepoName: row.name, anasloName: a.em || a.m, sameData: same });
      }
      if (same && a.src !== "m" && row.avgGsu && a.g) res.gtypes.push({ name: row.name, ratio: a.g / row.avgGsu });
      return;
    }
    const k = resolve(row.name);
    const g = groups.get(k);
    if (!g) { unmatchedMinrepo.push(row); return; }
    usedGroups.add(k);
    let rows = g.rows;
    let idleNos = [];
    if (row.total !== g.rows.length) {
      const active = g.rows.filter((r) => !isIdleRow(r));
      if (active.length === row.total) { idleNos = g.rows.filter(isIdleRow).map((r) => r.no); rows = active; }
    }
    const aAvgS = avg(rows, (r) => r.s);
    const aAvgG = avg(rows.filter((r) => !r.idle), (r) => r.g); // 稼働なし（0）の台はG数の判定に使わない
    const item = { name: row.name, key: k, mCount: row.total, aCount: g.rows.length, mAvg: row.avgSada, aAvg: aAvgS, mGsu: row.avgGsu, aGsu: aAvgG, idleNos, nos: g.rows.map((r) => r.no).sort((x, y) => x - y), idle: g.rows.filter(isIdleRow).map((r) => r.no) };
    res.matched.push(item);
    if (row.total !== rows.length) res.countMismatch.push(item);
    else if (row.avgGsu && aAvgG && !rows.some((r) => r.src === "m")) res.gtypes.push({ name: row.name, ratio: aAvgG / row.avgGsu }); // 代用（民レポのG数）が混ざる機種は使わない
  });
  const freeGroups = [...groups.values()].filter((g) => !usedGroups.has(g.key));
  unmatchedMinrepo.forEach((row) => {
    const cands = freeGroups.filter((g) => {
      if (g.rows.length !== row.total) return false;
      const aAvg = avg(g.rows, (r) => r.s);
      if (aAvg === null || row.avgSada === null) return false;
      return Math.abs(aAvg - row.avgSada) <= Math.max(50, Math.abs(row.avgSada) * 0.03);
    });
    if (cands.length === 1) {
      const g = cands[0];
      res.suggestions.push({ minrepoName: row.name, anasloName: g.name, count: row.total, mAvg: row.avgSada, aAvg: avg(g.rows, (r) => r.s) });
    } else res.minrepoOnly.push(row);
  });
  // ヒント：民レポにだけある機種の台数で差が埋まるか（アナスロが2機種を1つの名前でまとめている）
  res.countMismatch.forEach((it) => {
    const extra = it.aCount - it.mCount;
    const combo = res.minrepoOnly.find((r) => !r.isVariety && r.total === extra);
    if (combo) it.comboWith = { name: combo.name, count: combo.total };
  });
  const suggested = new Set(res.suggestions.map((s) => resolve(s.anasloName)));
  res.anasloOnly = freeGroups.filter((g) => !suggested.has(g.key)).map((g) => ({ name: g.name, count: g.rows.length }));
  return res;
}
// 比率（アナスロG ÷ 民レポG）からG数の種類を判定。0.97以上＝総回転数、0.92以下＝通常時。
export function gtypeFromRatio(ratio) {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return null;
  if (ratio >= 0.97) return "total";
  if (ratio <= 0.92) return "normal";
  return null;
}
// 判定の積み重ね。AT機でもATに入らなかった日は比率1.00になるので、
// 「一度でも通常時と判定された機種は通常時」とする（総回転数の判定は弱い証拠）。
// entry: { normal: 回数, total: 回数, lastRatio, lastDate }
export function gtypeOfEntry(entry) {
  if (!entry) return null;
  if (entry.normal > 0) return "normal";
  if (entry.total > 0) return "total";
  return null;
}

// その日の「イベント名 → 対象機種キーの集合」。いつもの対象機種＋その日の対象機種を合わせる。
export function eventTargetsOn(date, eventNames, eventTargets, dateEventTargets, resolve) {
  const out = new Map();
  eventNames.forEach((E) => {
    const names = [...((eventTargets || {})[E] || []), ...(((dateEventTargets || {})[date] || {})[E] || [])];
    if (names.length) out.set(E, new Set(names.map(resolve)));
  });
  return out;
}

// 民レポとアナスロのずれ（v0.3.2）。機種ごとの平均差枚（台数が一致する機種だけ）と、
// バラエティ台の台番号ごとの差枚で突き合わせ、1台あたりの平均のずれ（err）を出す。
// 同じ日のデータなら err は数十枚以内（実サンプルで約9枚）、違う日なら数百〜千枚以上になる。
export const DRIFT_OK = 60;
export const DRIFT_BAD = 250;
export function compareMinrepoAnaslo(overall, anasloRows, resolve) {
  const varietyNos = new Set(overall.modelRows.filter((r) => r.isVariety).map((r) => r.no));
  const groups = new Map();
  anasloRows.forEach((r) => { if (varietyNos.has(r.no)) return; const k = resolve(r.em || r.m); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const byNo = new Map(anasloRows.map((r) => [r.no, r]));
  let mTotal = 0, mCount = 0, hidden = 0, errSum = 0, w = 0;
  const aTotal = anasloRows.reduce((a, r) => a + (r.s || 0), 0);
  overall.modelRows.forEach((r) => {
    const n = r.isVariety ? 1 : r.total || 0;
    mCount += n;
    if (r.avgSada === null) { hidden += n; return; }
    mTotal += r.avgSada * n;
    if (r.isVariety) {
      const a = byNo.get(r.no);
      if (a && a.s !== null) { errSum += Math.abs(a.s - r.avgSada); w += 1; }
      return;
    }
    let rows = groups.get(resolve(r.name));
    if (rows && rows.length !== r.total) { const act = rows.filter((x) => !isIdleRow(x)); rows = act.length === r.total ? act : null; }
    if (!rows) return;
    const vals = rows.map((x) => x.s).filter((v) => v !== null);
    if (vals.length !== rows.length) return;
    errSum += Math.abs(vals.reduce((a, b) => a + b, 0) / vals.length - r.avgSada) * r.total;
    w += r.total;
  });
  return { mTotal, aTotal, diff: aTotal - mTotal, mCount, aCount: anasloRows.length, hidden, err: w ? errSum / w : null, matched: w };
}
export function driftLevel(c) {
  if (!c || c.err === null || c.matched < 20) return "unknown";
  if (c.err <= DRIFT_OK) return "ok";
  if (c.err <= DRIFT_BAD) return "warn";
  return "bad";
}

// =============================================================================
// エンジン（指示書 §4）
// =============================================================================
const CAP_NORMAL = 3900; // 通常時G数の信頼度上限（§4-1）
const CAP_TOTAL = 8000; // 総回転数の信頼度上限
export const MIN_N = 15;
export const GRADE_BANDS = [
  // v0.4.1：10/25のバックテストで見直し（+100を超えると勝率がそれ以上上がらず、旧A〜Cはほぼ同じ勝率だったため）
  { min: 100, grade: "S" }, { min: 60, grade: "A" }, { min: -10, grade: "B" },
  { min: -60, grade: "C" }, { min: -100, grade: "D" }, { min: -Infinity, grade: "E" },
];
// v0.4.6：ピックアップのランクを「予想勝率」で付ける（機種の今日の見通し＋台の点数×0.0005）。
//   境目は5/23〜10/26のバックテストの分布（15/15/20/20/15/15%）から。全体で S61%〜E32%（台の点数だけだと S56%〜E33%）。
export const PRED_GRADE_BANDS = [
  // v0.4.17：点数の重みを下げたのに合わせて、10/26までの割合（S8%・A15%・B16%・C18%・D28%・E15%）が同じになるように決め直し
  // v0.4.21：台の補正を入れたのに合わせて C・D・E の境目を下げた（Eは厳選）。12/15エクスポートの6/17〜12/14バックテスト（ページの台 40,200台日）：
  //   S 60.3%（10/27以降60.4%）・A 50.7%（50.9%）・B 43.5%・C 39.6%・D 33.5%・E 27.5%（23.2%、1日3台ほど）。SS は数字ではなく条件で付ける（ssConditionsFor）
  { min: 0.565, grade: "S" }, { min: 0.48, grade: "A" }, { min: 0.42, grade: "B" },
  { min: 0.35, grade: "C" }, { min: 0.26, grade: "D" }, { min: -Infinity, grade: "E" },
];
export const PRED_PTS_WEIGHT = 0.0001; // v0.4.17：0.0005→0.0001。台の点数は同じ日・同じ機種の中で当てられない（AUC 0.50、12/14解析）ので、並び順を決めるだけにする
// 設定っぽさの初当たりにRBだけを使う機種（BBが出玉と連動する機種）
export const SETLIKE_RB_ONLY = /カバネリ|モンキーターン|東京喰種/;
// v0.4.9：AT機の設定の見込み（引き継ぎメモv2 §3。2026-05-01〜10-26の実測。半年ごとくらいに再計算）
//   初当たり回数（アナスロのRB）n と通常G数 G から z＝(n−G/base)/√(c·G/base)、設定4（6）以上の見込みは正規近似の尤度比で。
//   c＝回数の分散÷平均（周期・天井で運だけより規則正しく当たるため1より小さい）。ratio＝通常G÷総回転（民レポの代用データ用）。
export const SETTING_Z_PARAMS = [
  { match: /カバネリ/, name: "カバネリ", base: 245.9, c: 0.57, hi4: 207.0, hi6: 188.7, ratio: 0.81, what: "ボーナス初当たり（RB）" },
  { match: /東京喰種/, name: "喰種", base: 252.7, c: 0.51, hi4: 224.3, hi6: 196.0, ratio: 0.74, what: "CZ回数（RB）" },
  { match: /モンキーターン/, name: "モンキーターンV", base: 285.1, c: 0.6, hi4: 246.1, hi6: 212.0, ratio: 0.66, what: "AT初当たり（RB）" },
];
export function settingZParamsOf(modelName) { return SETTING_Z_PARAMS.find((x) => x.match.test(String(modelName || ""))) || null; }
export function settingZ(prm, normalG, n, prior = 0.1) {
  if (!prm || !(normalG > 0) || n === null || n === undefined) return null;
  const m0 = normalG / prm.base;
  const z = (n - m0) / Math.sqrt(prm.c * m0);
  const post = (hi) => {
    const m1 = normalG / hi;
    const lr = Math.sqrt(m0 / m1) * Math.exp(-((n - m1) ** 2) / (2 * prm.c * m1) + ((n - m0) ** 2) / (2 * prm.c * m0));
    return (prior * lr) / (prior * lr + (1 - prior));
  };
  return { z, p4: post(prm.hi4), p6: post(prm.hi6), m0 };
}
// 日・機種の材料（予想日やその週・店全体のこと）か、台そのものの材料かの区別（表示用）
export const isDayPattern = (k) => /^(strongDay|dayDigit:|ev:|eventDay|noEvent|wd:|xEv:|evTail:|afterStrong|afterSemi|store3|week|evTarget|evNotTarget|m30)/.test(k);
export function predToGrade(p) { return PRED_GRADE_BANDS.find((b) => p >= b.min).grade; }
export function symbolPointsToGrade(points) {
  return GRADE_BANDS.find((b) => points >= b.min).grade;
}
export const GOOD_SYMBOLS = new Set(["☆", "〇"]);
const isGood = (s) => GOOD_SYMBOLS.has(s);

function sortedInsertRank(sorted, x) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
  let lo2 = lo, hi2 = sorted.length;
  while (lo2 < hi2) { const mid = (lo2 + hi2) >> 1; if (sorted[mid] <= x) lo2 = mid + 1; else hi2 = mid; }
  return sorted.length ? (lo + lo2) / 2 / sorted.length : null; // 中央順位（同値は真ん中）
}
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function poissonLogPmf(k, lambda) {
  if (lambda <= 0) return k === 0 ? 0 : -Infinity;
  let lf = 0;
  for (let i = 2; i <= k; i++) lf += Math.log(i);
  return -lambda + k * Math.log(lambda) - lf;
}
export function findProfile(modelKey, profiles) {
  const p = profiles || SETTING_PROFILES;
  for (const name of Object.keys(p)) if (normalizeModelName(name) === modelKey) return p[name];
  return null;
}
// 設定別の事後確率（一様事前）
export function evaluateSettingLikelihood(profile, rec) {
  if (!profile || !rec.g || rec.g <= 0) return null;
  const n = profile.settings.length;
  let logs;
  if (profile.type === "A") {
    if (rec.bb === null || rec.rb === null) return null;
    logs = profile.settings.map((_, i) => poissonLogPmf(rec.bb, rec.g / profile.big[i]) + poissonLogPmf(rec.rb, rec.g / profile.reg[i]));
  } else {
    const f = profile.count || "bb";
    const hits = f === "bbrb" ? (rec.bb ?? 0) + (rec.rb ?? 0) : rec[f];
    if (hits === null || hits === undefined) return null;
    logs = profile.settings.map((_, i) => poissonLogPmf(hits, rec.g / profile.hit[i]));
  }
  const mx = Math.max(...logs);
  const rel = logs.map((l) => Math.exp(l - mx));
  const sum = rel.reduce((a, b) => a + b, 0);
  return rel.map((v) => v / sum).slice(0, n);
}

// 生の読み取り（0〜1）：確率表あり→設定の期待位置（設定1=0, 最高設定=1）、
// 確率表なし→店内（このページの同じ機種）での合算確率の順位（暫定）。
export function rawHitReading(rec, modelCtx) {
  if (!rec.g || rec.g <= 0) return null;
  if (modelCtx.profile) {
    const post = evaluateSettingLikelihood(modelCtx.profile, rec);
    if (!post) return null;
    const n = post.length;
    return post.reduce((a, p, i) => a + p * (n > 1 ? i / (n - 1) : 0), 0);
  }
  const hits = (rec.bb ?? 0) + (rec.rb ?? 0);
  if (rec.bb === null && rec.rb === null) return null;
  return sortedInsertRank(modelCtx.rateSorted, hits / rec.g);
}

// 設定期待度（§4-1）
export function settingLikelihoodScore(rec, modelCtx, isStrongDay) {
  const raw = rawHitReading(rec, modelCtx);
  if (raw === null) return null;
  const cap = modelCtx.gtype === "total" ? CAP_TOTAL : CAP_NORMAL;
  const confidence = Math.min(1, (rec.g || 0) / cap);
  const normalized = raw * confidence; // 0側に寄せる（「50に寄せる」方式は不採用）
  const trendComp = rec.s === null ? 0.5 : sortedInsertRank(modelCtx.sadaSorted, rec.s);
  const probWeight = 0.2 + 0.6 * confidence;
  let score = normalized * probWeight + trendComp * (1 - probWeight);
  if (isStrongDay) score += 0.02;
  score = Math.max(0, Math.min(1, score));
  return { score, raw, confidence, lowGsuFlag: confidence < 0.5 && rec.s !== null && rec.s >= 1000 };
}

// pageDays: [{ date, machines: [{ key, no, model, modelKey, g, s, bb, rb, src }] }]（日付昇順）
// opts: { profiles, gtypeOf(modelKey), eventsOn(date)->[名前], isStrong(date), isSemi(date) }
export function buildSymbolContext(pageDays, opts) {
  const o = opts || {};
  const eventsOn = o.eventsOn || (() => []);
  const isStrong = o.isStrong || (() => false);
  const isSemi = o.isSemi || (() => false);
  const targetsOn = o.targetsOn || (() => new Map()); // date -> Map(イベント名 -> Set(機種キー))
  const dates = pageDays.map((d) => d.date);
  // gapBefore[di]：dates[di-1] と dates[di] の間に「店休日ではない日」がある（＝データが無い営業日。前日→翌日としてつなげない）
  // closedSet を渡さない時（テスト・古い呼び出し）は、データなしの日だけを見る
  const gapBefore = dates.map((d, i) => {
    if (i === 0) return false;
    if (!o.closedSet) return hasNoDataBetween(dates[i - 1], d, o.noDataSet);
    for (let x = addDays(dates[i - 1], 1); x < d; x = addDays(x, 1)) if (!o.closedSet.has(x)) return true;
    return false;
  });
  const modelCtx = new Map();
  const getModelCtx = (mk) => {
    if (!modelCtx.has(mk)) {
      const gtype = o.gtypeOf ? o.gtypeOf(mk) : null;
      const profile = o.profileOf ? o.profileOf(mk) : findProfile(mk, o.profiles);
      modelCtx.set(mk, { key: mk, gtype, profile, rateSorted: [], sadaSorted: [] });
    }
    return modelCtx.get(mk);
  };
  pageDays.forEach((day) => day.machines.forEach((m) => {
    const c = getModelCtx(m.modelKey);
    const cap = c.gtype === "total" ? CAP_TOTAL : CAP_NORMAL;
    if (m.g && m.g >= cap * 0.25 && (m.bb !== null || m.rb !== null)) c.rateSorted.push(((m.bb ?? 0) + (m.rb ?? 0)) / m.g);
    if (m.s !== null && m.s !== undefined) c.sadaSorted.push(m.s);
  }));
  modelCtx.forEach((c) => { c.rateSorted.sort((a, b) => a - b); c.sadaSorted.sort((a, b) => a - b); });

  // 台ごとの記録列
  const machines = new Map();
  const readingsForPct = [];
  pageDays.forEach((day, di) => {
    const strong = isStrong(day.date);
    day.machines.forEach((m) => {
      const c = getModelCtx(m.modelKey);
      const cap = c.gtype === "total" ? CAP_TOTAL : CAP_NORMAL;
      const exp = settingLikelihoodScore(m, c, strong);
      const rec = { di, date: day.date, g: m.g, s: m.s, bb: m.bb, rb: m.rb, src: m.src, reading: exp ? exp.raw : null, exp, enough: !!(m.g && m.g >= cap * 0.25) };
      const zp = settingZParamsOf(m.model);
      if (zp && m.g > 0 && m.rb !== null && m.rb !== undefined) rec.sz = settingZ(zp, m.src === "m" ? m.g * zp.ratio : m.g, m.rb, strong ? 0.2 : 0.1);
      if (rec.reading !== null && rec.enough) readingsForPct.push(rec.reading);
      if (!machines.has(m.key)) machines.set(m.key, { key: m.key, no: m.no, model: m.model, modelKey: m.modelKey, recs: [] });
      const mm = machines.get(m.key);
      mm.model = m.model;
      mm.recs.push(rec);
    });
  });
  // v0.4.0：その日の同じ機種の中での差枚の順位（0＝最下位〜1＝1位。3台以上ある時だけ）
  const byDayModel = new Map();
  machines.forEach((m) => m.recs.forEach((rec) => {
    if (rec.s === null || rec.s === undefined) return;
    const k = `${rec.di}|${m.modelKey}`;
    if (!byDayModel.has(k)) byDayModel.set(k, []);
    byDayModel.get(k).push(rec);
  }));
  byDayModel.forEach((list) => {
    if (list.length < 3) return;
    list.sort((a, b) => a.s - b.s);
    list.forEach((rec, idx) => { rec.rankPct = idx / (list.length - 1); });
  });
  // v0.4.1：設定っぽさ（初当たり・その台のいつもより粘られたか・差枚の3つを機種の中での位置にして平均。0〜100）
  //   見切り＝その日いつもより回されず（下位1/3）、差枚が±1000枚の中途半端、初当たりも機種平均以下
  //   入ってそう＝初当たりも粘られ方も上位1/3、または差枚が機種の上位10%
  {
    const byModel = new Map();
    machines.forEach((m) => m.recs.forEach((rec) => { if (!byModel.has(m.modelKey)) byModel.set(m.modelKey, []); byModel.get(m.modelKey).push({ m, rec }); }));
    const pctMap = (arr, val) => { const xs = arr.map(val).filter((v) => v !== null && v !== undefined && !Number.isNaN(v)).sort((a, b) => a - b); return (v) => (v === null || v === undefined || Number.isNaN(v) || !xs.length ? null : sortedInsertRank(xs, v)); };
    byModel.forEach((list) => {
      // v0.4.8：カバネリ・モンキーターンはBBにAT中の当たりが入り出玉と連動する（差枚との相関0.9）ため、初当たりに近いRBだけを使う
      const rbOnly = SETLIKE_RB_ONLY.test(String(list[0].m.model || ""));
      const hitsOf = (rec) => (rbOnly ? rec.rb : rec.bb + rec.rb);
      let K = 0, G = 0;
      list.forEach(({ rec }) => { if (rec.g > 0 && rec.bb !== null && rec.bb !== undefined && rec.rb !== null && rec.rb !== undefined) { K += hitsOf(rec); G += rec.g; } });
      const mrate = G ? K / G : null;
      list.forEach(({ rec }) => {
        rec.hitShr = mrate && rec.g > 0 && rec.bb !== null && rec.bb !== undefined && rec.rb !== null && rec.rb !== undefined ? (hitsOf(rec) + mrate * 3000) / (rec.g + 3000) / mrate : null;
      });
      // その台のいつもの回転数（その日より前の5日以上の平均）と比べた今日
      const seen = new Set();
      list.forEach(({ m }) => {
        if (seen.has(m.key)) return; seen.add(m.key);
        let sum = 0, n = 0;
        m.recs.forEach((rec) => { rec.gRel = n >= 5 && rec.g > 0 ? rec.g / (sum / n) : null; if (rec.g > 0) { sum += rec.g; n += 1; } });
      });
      const hitP = pctMap(list, (x) => x.rec.hitShr), sP = pctMap(list, (x) => x.rec.s);
      const byDay = new Map();
      list.forEach((x) => { if (!byDay.has(x.rec.di)) byDay.set(x.rec.di, []); byDay.get(x.rec.di).push(x); });
      byDay.forEach((dl) => {
        const gP = pctMap(dl, (x) => (x.rec.gRel !== null ? x.rec.gRel : null));
        const gRaw = pctMap(dl, (x) => x.rec.g);
        dl.forEach(({ rec }) => {
          if (!(rec.g > 0) || rec.s === null || rec.s === undefined) { rec.setLike = null; return; }
          const h = hitP(rec.hitShr), gp = rec.gRel !== null ? gP(rec.gRel) : gRaw(rec.g), sp = sP(rec.s);
          const parts = [h, gp, sp].filter((v) => v !== null);
          rec.setLike = parts.length >= 2 ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100) : null;
          rec.mikiri = gp !== null && gp <= 1 / 3 && Math.abs(rec.s) <= 1000 && rec.hitShr !== null && rec.hitShr < 1;
          rec.iri = (h !== null && gp !== null && h >= 2 / 3 && gp >= 2 / 3) || (sp !== null && sp >= 0.9);
        });
      });
    });
  }
  // v0.4.0：機種ごとの「直近30日の1台平均」の位置（機種の中で下位1/3＝lo・上位1/3＝hi）
  const model30 = new Map();
  {
    const perModel = new Map();
    byDayModel.forEach((list, k) => {
      const [di, mk] = [parseInt(k, 10), k.slice(k.indexOf("|") + 1)];
      if (!perModel.has(mk)) perModel.set(mk, new Array(dates.length).fill(null));
      perModel.get(mk)[di] = list.reduce((a, x) => a + x.s, 0) / list.length;
    });
    perModel.forEach((arr, mk) => {
      const l30 = arr.map((_, di) => {
        const w = arr.slice(Math.max(0, di - 29), di + 1).filter((v) => v !== null);
        return w.length >= 20 ? w.reduce((a, b) => a + b, 0) / w.length : null;
      });
      const sorted = l30.filter((v) => v !== null).sort((a, b) => a - b);
      if (sorted.length < 30) return;
      const lo = quantile(sorted, 1 / 3), hi = quantile(sorted, 2 / 3);
      model30.set(mk, l30.map((v) => (v === null ? null : v <= lo ? "lo" : v >= hi ? "hi" : null)));
    });
  }
  readingsForPct.sort((a, b) => a - b);
  const p20 = quantile(readingsForPct, 0.2);
  const p50 = quantile(readingsForPct, 0.5);
  const p80 = quantile(readingsForPct, 0.8);
  // 記号（§4-2）：読み取りの階層（p20/p50/p80）× 差枚
  machines.forEach((m) => m.recs.forEach((r) => { r.sym = classifySymbol(r, { p20, p50, p80 }); }));
  return { dates, gapBefore, machines, p20, p50, p80, eventsOn, isStrong, isSemi, targetsOn, modelCtx, sampleCount: readingsForPct.length, model30, storeLevel: o.storeLevel || null, weekPlay: o.weekPlay || null, weekRec: o.weekRec || null };
}
export function classifySymbol(r, p) {
  if (!r.enough || r.reading === null || p.p20 === null || r.s === null || r.s === undefined) return "－";
  if (r.reading <= p.p20) return "×";
  if (r.reading >= p.p80) return r.s > 0 ? "☆" : "▽";
  if (r.reading >= p.p50) return r.s > 0 ? "〇" : "▽";
  return "□";
}

// 指示書 §4-3 のパターン一覧。i = 台の記録の位置（その日 d まで）、target = 予想対象日。
export function patternKeysAt(ctx, m, i, target) {
  const r = m.recs;
  const out = [];
  const add = (key, label, kind = "pattern") => out.push({ key, label, kind });
  const sym = (k) => (k >= 0 && r[k] ? r[k].sym : null);
  const s0 = sym(i), s1 = sym(i - 1), s2 = sym(i - 2);
  const d = r[i].date;
  // 連続性は「ページの日付で連続している記録」に限る
  const contiguous = (k) => k >= 1 && r[k].di - r[k - 1].di === 1 && !(ctx.gapBefore && ctx.gapBefore[r[k].di]);
  const c1 = contiguous(i), c2 = c1 && contiguous(i - 1);

  // 前日結果
  add(`prev:${s0}`, `前日${s0}`);
  // 連続
  if (c1 && s0 === "×" && s1 === "×") add("x2", "×2連続");
  if (c2 && s0 === "×" && s1 === "×" && s2 === "×") add("x3", "×3連続");
  if (c1 && isGood(s0) && isGood(s1)) add("g2", "☆〇2連続");
  if (c2 && isGood(s0) && isGood(s1) && isGood(s2)) add("g3", "☆〇3連続");
  const mid = (x) => x === "▽" || x === "□";
  if (c1 && mid(s0) && mid(s1)) add("m2", "▽□2連続");
  // 2日シーケンス
  if (c1) add(`seq:${s1}${s0}`, `2日の並び ${s1}→${s0}`);
  // 末尾
  const tail = m.no % 10;
  const tdig = parseInt(target.slice(8, 10), 10) % 10;
  if (tail === tdig) add(`tailMatch:${s0}`, `台番末尾＝予想日の日付末尾 ＋ 前日${s0}`);
  add(`tail${tail}:${s0}`, `台番末尾${tail} ＋ 前日${s0}`);
  // 予想日のイベント
  const tEvents = ctx.eventsOn(target);
  if (s0 === "×") tEvents.forEach((E) => add(`xEv:${E}`, `前日× ＋ 予想日が「${E}」`));
  if (s0 === "×") for (let N = 4; N <= 7; N++) if (isGood(sym(i - N))) add(`xAgo${N}`, `前日× ＋ ${N}日前☆〇`);
  // 差枚の足（記録ベース）
  const trail = (k, endOffset = 0) => {
    const end = i - endOffset;
    if (end - k + 1 < 0) return null;
    let t = 0;
    for (let j = end - k + 1; j <= end; j++) { if (r[j].s === null || r[j].s === undefined) return null; t += r[j].s; }
    return t;
  };
  const t7 = trail(7), t10 = trail(10), t14 = trail(14), t20 = trail(20), t30 = trail(30);
  const loseStreak1 = r[i].s !== null && r[i].s < 0 && i >= 1 && r[i - 1].s !== null && r[i - 1].s >= 0;
  if (t7 !== null && t7 >= 10000 && loseStreak1) add("big7lose1", "7日足+10000以上 × 1連敗のみ");
  if (t14 !== null && t14 >= 20000) add("big14", "14日足+20000以上（大勝ち）");
  if (t10 !== null && t10 >= 10000) add("t10up", "10日足+10000以上");
  if (t20 !== null && t20 >= 10000) add("t20up", "20日足+10000以上");
  if (t30 !== null && t30 >= 10000) add("t30up", "30日足+10000以上");
  if (t20 !== null && t20 <= -10000) add("t20down", "20日足-10000以下");
  if (t10 !== null && t10 <= -5000 && t10 >= -10000) add("t10dip", "10日足-5000〜-10000");
  // 凹み上げ：その前の10記録が-5000以下に凹んでいて、前日プラス
  const prev10 = trail(10, 1);
  if (prev10 !== null && prev10 <= -5000 && r[i].s !== null && r[i].s > 0) add("dipUp", "凹み上げ（10日-5000以下→前日プラス）");
  // イベント翌日
  if (ctx.isStrong(d)) add("afterStrong", "前日が強いイベント");
  if (ctx.isSemi(d)) add("afterSemi", "前日が準イベント");
  // 予想日の属性
  add(`dayDigit:${tdig}`, `予想日の日付末尾${tdig}`);
  if (tEvents.length) {
    add("eventDay", "予想日がイベント日");
    tEvents.forEach((E) => {
      add(`ev:${E}`, `予想日がイベント「${E}」`);
      if (tail === tdig) add(`evTail:${E}`, `予想日が「${E}」＋ 台番末尾＝日付末尾`);
    });
  } else add("noEvent", "予想日がイベント無し");
  if (ctx.isStrong(target)) add("strongDay", "予想日が強いイベント");
  // イベント対象機種（v0.2.0）
  const tgMap = ctx.targetsOn ? ctx.targetsOn(target) : new Map();
  if (tgMap.size) {
    const hitEvents = [...tgMap.entries()].filter(([, set]) => set.has(m.modelKey)).map(([E]) => E);
    if (hitEvents.length) {
      add("evTarget", "予想日のイベント対象機種");
      hitEvents.forEach((E) => add(`evTarget:${E}`, `予想日の「${E}」の対象機種`));
    } else add("evNotTarget", "予想日は対象機種があるイベントで対象外");
  }
  // 自己平均比ローテーション（好調）
  if (i >= 9) {
    const all = r.slice(0, i + 1).map((x) => x.s).filter((v) => v !== null && v !== undefined);
    const last3 = r.slice(i - 2, i + 1).map((x) => x.s).filter((v) => v !== null && v !== undefined);
    if (all.length >= 10 && last3.length === 3) {
      const avgAll = all.reduce((a, b) => a + b, 0) / all.length;
      const avg3 = last3.reduce((a, b) => a + b, 0) / 3;
      if (avg3 >= avgAll + 1000) add("rotHot", "自己平均比で好調（直近3日）");
    }
  }
  // v0.4.0 追加（10/16の全データ分析で見つかったもの。効くかどうかは他と同じく実測で点数化）
  const rk = r[i].rankPct;
  if (rk !== undefined) {
    if (rk >= 0.9) add("prevRankTop", "前日 同じ機種の中で差枚上位10%");
    else if (rk <= 0.1) add("prevRankBottom", "前日 同じ機種の中で差枚下位10%");
  }
  if (r[i].s !== null && r[i].s !== undefined) {
    if (r[i].s <= -3000) add("prevBigLose", "前日-3000枚以下（大負け）");
    else if (r[i].s >= 3000) add("prevBigWin", "前日+3000枚以上（大勝ち）");
  }
  if (c1 && r[i].g !== null && r[i].g !== undefined && r[i - 1].g !== null && r[i - 1].g !== undefined) {
    const dg = r[i].g - r[i - 1].g;
    if (dg >= 2000) add("gUp", "前日のG数が前々日より2000G以上増加");
    else if (dg <= -2000) add("gDown", "前日のG数が前々日より2000G以上減少");
  }
  if (ctx.weekRec && ctx.weekRec(m.modelKey, target)) add("weekOsusume", "予想日の週の店のオススメ機種（登録）");
  const wp = ctx.weekPlay ? ctx.weekPlay(m.modelKey, target) : null;
  if (wp === "hot") add("weekHot", "予想日の週にいつもより回されている機種（オススメっぽい）");
  else if (wp === "cold") add("weekCold", "予想日の週にいつもより回されていない機種");
  const st = ctx.storeLevel ? ctx.storeLevel(d) : null;
  if (st === "hi") add("store3hi", "店の直近3日が出ている（上位25%）");
  else if (st === "lo") add("store3lo", "店の直近3日が出ていない（下位25%）");
  const m30 = ctx.model30 && ctx.model30.get(m.modelKey);
  const m30v = m30 ? m30[r[i].di] : null;
  if (m30v === "lo") add("m30lo", "機種の直近30日が悪い（下位1/3）");
  else if (m30v === "hi") add("m30hi", "機種の直近30日が良い（上位1/3）");
  // 曜日
  add(`wd:${weekdayOf(target)}`, `予想日が${WD[weekdayOf(target)]}曜日`);
  // 月に☆〇 → 翌日（2通りの解釈を両方実装：今月の☆〇回数／月曜の☆〇）
  const ym = d.slice(0, 7);
  let cnt = 0;
  for (let j = i; j >= 0 && r[j].date.startsWith(ym); j--) if (isGood(r[j].sym)) cnt += 1;
  add(`month:${Math.min(cnt, 2)}`, `今月の☆〇 ${cnt >= 2 ? "2回以上" : `${cnt}回`}`);
  if (weekdayOf(d) === 1 && isGood(s0)) add("monGood", "前日（月曜）が☆〇");
  // 台番号固定・台ごとの持続性
  add(`fixed:${m.key}`, `台番号固定（${m.no}番）`, "fixed");
  add(`persist:${m.key}:${isGood(s0) ? 1 : 0}`, `台の持続性（前日${isGood(s0) ? "☆〇" : "☆〇以外"}）⚠️低信頼`, "persist");
  return out;
}

// 全履歴から「パターン該当台の翌日☆〇率 − 全体☆〇率」を測る（§4-3）
export function learnSymbolPatternWeights(ctx) {
  const agg = new Map();
  let total = 0, hits = 0;
  ctx.machines.forEach((m) => {
    const r = m.recs;
    for (let i = 0; i + 1 < r.length; i++) {
      if (r[i + 1].di !== r[i].di + 1) continue; // 翌日（ページの次の日付）に記録がある時だけ
      if (ctx.gapBefore && ctx.gapBefore[r[i + 1].di]) continue; // 間にデータなしの日がある組み合わせは使わない
      const nxt = r[i + 1].sym;
      if (nxt === "－") continue; // 判定不可は学習に使わない
      const good = isGood(nxt) ? 1 : 0;
      total += 1; hits += good;
      patternKeysAt(ctx, m, i, r[i + 1].date).forEach((p) => {
        if (!agg.has(p.key)) agg.set(p.key, { key: p.key, label: p.label, kind: p.kind, n: 0, hits: 0 });
        const a = agg.get(p.key);
        a.n += 1; a.hits += good;
      });
    }
  });
  const base = total ? hits / total : null;
  const weights = new Map();
  if (base !== null) {
    agg.forEach((a) => {
      const rate = a.hits / a.n;
      const raw = (rate - base) * 100 * (a.n >= 50 ? 3 : 2) * Math.min(1, Math.sqrt(a.n / 20));
      let points;
      if (a.kind === "fixed") { if (a.n < 50) return; points = raw / 10; }
      else if (a.kind === "persist") { if (a.n < 12) return; points = Math.max(-15, Math.min(15, raw)); }
      else { if (a.n < MIN_N) return; points = raw; }
      weights.set(a.key, { ...a, rate, points });
    });
  }
  return { base, total, weights, rawCount: agg.size };
}

// v0.4.21：台ごとの実測補正（同じ日・同じ機種の中での位置。12/17指示書を12/15エクスポートで手元確認し、再現したものだけ）
//   確認（台×日、日ごとにまとめたブートストラップ、同じ日・同じ機種の平均との差）：
//   AT（SAO2除く）前3日凹み×前3日高稼働 +2.0pt（前+2.2/中+2.2/新+1.1）／前日低稼働×勝ち −0.6pt
//   AT 普通の木金×前7日凹み×高稼働 +3.0pt／普通の金曜×前7日好調 −2.9pt（全機種）
//   SAO2 前5日の真ん中50% +3.3pt・下位1/4 −5.8pt（前3日凹み順は逆効果だった）
//   ジャグラー 前日高稼働×勝ち −0.9pt／6連敗以上 +3.4pt
//   入れなかったもの：ジャグラー列角（勝率+0.5ptで逆向き）、昨日誤爆（−2.2pt・p=0.12で表示だけ）、AT好調（−0.1pt）、8の日の全台系率0.35以上（1位以外は45%で8の日平均と同じ）
// v0.4.21：大きく出た台の「本物の高設定っぽい出方」と「誤爆っぽい出方」（マトリクス表の💎・⚡。表示だけ）
//   12/15エクスポートで確認：同じ日・同じ機種のほかの台の勝率（設定が入った日の目安）が、💎の台の日は⚡の台の日より高い。
//   ジャグラー 60%対43%、ミリオンゴッド 42%対35%、VVV 40%対35%、VVV2 41%対38%。
//   RB初当たり系（北斗・カバネリ・吉宗など）は差が無かった（43%対43%）ので出さない。
export function fingerprintOf(r, modelName) {
  if (!r || !(r.g > 0) || r.s === null || r.s === undefined || r.src === "m") return null;
  const g = r.g, s = r.s, bb = r.bb ?? 0, rb = r.rb ?? 0, nm = String(modelName || "");
  if (/ジャグ/.test(nm)) {
    if (g >= 3500 && rb / g >= 1 / 280 && (bb + rb) / g >= 1 / 135 && s > 0) return "clean";
    if (g >= 3000 && rb / g <= 1 / 380 && s >= 1000) return "lucky";
    return null;
  }
  if (/ヴァルヴレイヴ2/.test(nm)) { if (s >= 2000 && g >= 5000 && bb > 0 && g / bb >= 68) return "clean"; if (s >= 2000 && (g < 4500 || (bb > 0 && g / bb < 62))) return "lucky"; return null; }
  if (/ヴァルヴレイヴ/.test(nm)) { if (s >= 2000 && g >= 5000 && bb > 0 && g / bb >= 75) return "clean"; if (s >= 2000 && (g < 4500 || (bb > 0 && g / bb < 65))) return "lucky"; return null; }
  if (/ミリオンゴッド/.test(nm)) { if (s >= 2000 && g >= 5000 && (bb / g) * 1000 <= 1.0) return "clean"; if (s >= 2000 && (bb / g) * 1000 >= 1.4) return "lucky"; return null; }
  return null;
}
// v0.4.21：SS（別格枠）。12/15エクスポートで確認：アクキー×マイジャグ 6回・270台中199勝（73.7%、6回とも48%以上）、
//   8のつく日×前日までの全台系率1位（zenFavorites）、新台開放初日の新台（5回とも65〜76%）
export function ssConditionsFor({ ovr, target, eventsOn, resolve }) {
  const evs = eventsOn(target);
  let zen1 = null;
  if (evs.includes("8のつく日")) {
    const dates = Object.keys(ovr || {}).filter((d) => d < target).sort();
    if (dates.length) { const z = zenFavorites({ ovr, dates, event: "8のつく日", eventsOn, resolve, top: 1, minZ: 1 }); if (z.days >= 3 && z.list.length) zen1 = z.list[0].key; }
  }
  const akk = evs.includes("アクキー");
  return { zen1, akk, reasonOf: (mk, name) => (zen1 && mk === zen1 ? "🔥8の日全台系1位" : akk && /マイジャグ/.test(name || "") ? "🔑アクキー×マイジャグ" : null) };
}
// v0.4.22：同じ機種の中の「★本命／○ふつう／▽後回し」（指示書12/17-2。12/17エクスポートで手元確認、同じ日・同じ機種の平均との差）
//   SAO2 ★前5日中盤 +3.3pt／▽凹み・好調 −3.6pt（日ごとの★−▽ +6.4pt、95%範囲+2.4〜+10.4）
//   AT（SAO2除く）★前3日粘られ凹み／▽前7日1位・前5日好調・昨日高設定・昨日高RB不発：★+1.1pt／▽−0.5pt（★−▽ +1.7pt、+0.6〜+2.8）
//   ジャグラー ★6連敗以上 +3.4pt／▽昨日の相対誤爆・マイジャグVの前7日凹み×高稼働 −2.7pt
//   指示書から変えたところ：ジャグラーの★は4連敗→6連敗（4〜5連敗は−0.9pt）。AT★の「4連敗」「前5日粘られ凹み」は入れない（+0.3／+0.8pt）。沖ドキ系は差が偶然の範囲（★−▽ +2.0pt、−1.1〜+5.0）なので付けない
// v0.4.23（グラビ第9〜11弾、12/17エクスポートで手元確認。同じ日・同じ機種の平均との差）
//   ★3*3隣スライド（AT＋ジャグラー）：日ごと +2.9pt（95%範囲 +0.6〜+5.4、21日、前+0.6/中+5.1/新+3.5）。v0.4.22で★でなかった台だけでも +3.0pt
//   ▽今月出しすぎ（AT、10日以降・今月7日以上・今月の差枚が機種内上位1/4）：v0.4.22で無印だった台は −2.6pt（−4.2〜−0.9、前−1.5/中−4.3/新−1.5）
//   強い日の列角の機種端は全体 +4.2pt だが、v0.4.22で★でなかった台だけだと +2.5pt（−2.3〜+7.5）で偶然の範囲 → ★にせず🎯印だけ
//   合わせると★−▽（日ごと）：AT +2.9→+3.0pt、ジャグラー +8.0→+8.5pt
export function tamayaRowLayout(dai) {
  // v0.4.24：持ち主のスプレッドシートの配置図（506台）に合わせた（グラビ確認）。727〜1034 は今まで通り
  const d = Number(dai);
  if (d >= 727 && d <= 1034) {
    const r = Math.floor((d - 727) / 22), off = (d - 727) % 22, pos = r % 2 === 0 ? off : 21 - off, start = 727 + r * 22;
    const at = (q) => (q >= 0 && q < 22 ? start + (r % 2 === 0 ? q : 21 - q) : null);
    return { rowId: r, pos, rowLen: 22, isRowEdge: pos === 0 || pos === 21, leftDai: at(pos - 1), rightDai: at(pos + 1) };
  }
  const SEGS = [
    [102, 529, 550, false], [103, 551, 572, true], [104, 573, 594, false], [100, 1035, 1058, false], [101, 1059, 1073, true],
    [110, 677, 687, false], [111, 666, 676, true], [112, 658, 661, false], [113, 662, 665, false], [114, 638, 641, true], [115, 642, 645, false],
    [116, 646, 651, true], [117, 652, 657, false], [118, 631, 637, true], [119, 624, 630, false], [120, 595, 600, false], [121, 602, 615, false], [122, 617, 623, true],
  ];
  for (const [rowId, lo, hi, rev] of SEGS) {
    if (d >= lo && d <= hi) {
      const len = hi - lo + 1, pos = rev ? hi - d : d - lo;
      return { rowId, pos, rowLen: len, isRowEdge: pos === 0 || pos === len - 1, leftDai: pos > 0 ? (rev ? d + 1 : d - 1) : null, rightDai: pos < len - 1 ? (rev ? d - 1 : d + 1) : null };
    }
  }
  if (d === 601 || d === 616) return { rowId: 123, pos: 0, rowLen: 1, isRowEdge: true, leftDai: null, rightDai: null };
  return { rowId: -1, pos: -1, rowLen: 0, isRowEdge: false, leftDai: null, rightDai: null };
}
export function cleanLikeForTier(r, modelName, baseRb) {
  if (!r || !(r.g > 0) || r.s === null || r.s === undefined || r.src === "m") return null;
  const f = fingerprintOf(r, modelName); if (f) return f;
  const g = r.g, s = r.s, rb = r.rb ?? 0, nm = String(modelName || "");
  if (/ジャグ|ヴァルヴレイヴ|ミリオンゴッド/.test(nm)) return null;
  if (baseRb && baseRb >= 1 / 500) return g >= 2500 && rb / g >= baseRb * 1.2 && s > 0 ? "clean" : null;
  return g >= 4000 && s >= 2500 ? "clean" : null;
}
// v0.4.24（グラビ12/21、12/21エクスポートで確認）：AT ★★超本命＝前3日と前5日の両方で粘られ凹み 日ごと+3.0pt（+1.4〜+4.6、前+2.7/中+4.4/新+2.3、差枚+191枚）。
//   前3日だけは+1.2pt、前5日だけは+0.4ptで弱い（前5日だけは★にしない）。SAO2の★は「W中盤」＝前5日・前3日とも真ん中 +4.9pt（+2.1〜+7.9）、前5日だけ真ん中は−1.0ptなので無印
// v0.4.25（グラビ12/22、12/21エクスポートで確認。同じ日・同じ機種の平均との差、日ごと）
//   ジャグラー★ 2日続けて凹み粘り（−1000枚以下×4000G以上が2日）+5.6pt（強い日は+14.6pt・64台日）／6台以上の機種の6連敗 +3.9pt（5台以下は−4.7pt）／昨日大凹み粘り +3.1pt
//   ジャグラー▽ 昨日中勝ち（+1000〜3000枚）−1.7pt（−3.0〜−0.5）／前14日の稼働が機種内下位20% −1.6pt（−2.7〜−0.5）。昨日+2000枚以上は−0.4ptで入れない
//   ジャグラー全体の★−▽：+5.7pt（+3.5〜+7.9、前+4.6/中+5.6/新+5.0）。★は3%→7%、▽は5%→35%に増える
//   沖ドキ系 ★昨日大凹み粘り・大負け +2.1pt／▽昨日+2000枚以上 −3.3pt（★−▽ +5.4pt、+2.7〜+8.1、前+3.2/中+4.8/新+7.7）
//   AT：カバネリの4連敗以上 +7.7pt（+1.9〜+13.3、335台日）。トリプル粘られ凹み（前10日も）は+4.1ptで🔥★★の印
//   入れなかったもの：★★2日連続（全体は偶然の範囲にかかり、10/27以降+0.0pt。★にした）、強い日のリアル列角（+1.8pt、10/27以降−1.1pt）、おすすめ週の昨日大凹み粘り（+1.3pt）、2台バラエティ（★+0.3pt・▽−0.6pt）
// v0.4.26（グラビ12/22 Phase 22〜25、12/21エクスポートで確認。同じ日・同じ機種の平均との差、日ごと）
//   ジャグラー★ 前21日の差枚が機種内ワースト20%（▽に当たらなかった台）+3.4pt（+1.8〜+4.9、前+3.1/中+3.7/新+2.0）。★は7%→17%、★−▽は+5.0pt
//   AT（カバネリ・VVV2・喰種・乙女5・SAO2を除く）★前3日粘られ凹み＋前30日ワースト20% → ★★ +7.0pt（+2.0〜+11.8、409台日）
//   入れなかったもの：AT昨日早見切りちょい勝ちの▽（−1.4pt、−4.1〜+1.6）、弱点4ATの昨日−2500枚以下の▽（−2.4pt、−4.8〜+0.2）、SAO2強日スライド（+5.4pt、−1.2〜+11.7）
export function computeSeatTier(x) {
  const none = { tier: "mid", label: "", reason: "" };
  const has = (v) => v !== undefined && v !== null;
  if (x.sao) {
    if (!has(x.rk_s5)) return none;
    if (x.rk_s5 > 0.25 && x.rk_s5 <= 0.75) return has(x.rk_s3) && x.rk_s3 > 0.25 && x.rk_s3 <= 0.75 ? { tier: "star", label: "★本命", reason: "W中盤（前5日・前3日）" } : none; // v0.4.24
    if (x.rk_s5 <= 0.25) return { tier: "back", label: "▽後回し", reason: has(x.rk_g5) && x.rk_g5 >= 0.67 ? "前5日凹み×高稼働" : "前5日凹み" };
    return { tier: "back", label: "▽後回し", reason: "前5日好調" };
  }
  if (x.cat === "at") {
    const c3 = has(x.rk_s3) && has(x.rk_g3) && x.rk_s3 <= 0.25 && x.rk_g3 >= 0.67, c5 = has(x.rk_s5) && has(x.rk_g5) && x.rk_s5 <= 0.25 && x.rk_g5 >= 0.67;
    const c10 = has(x.rk_s10) && has(x.rk_g10) && x.rk_s10 <= 0.2 && x.rk_g10 >= 0.7;
    if (c3 && c5) return { tier: "super", label: c10 ? "🔥★★超本命" : "★★超本命", reason: c10 ? "トリプル粘られ凹み（前3・5・10日）" : "W粘られ凹み（前3日・前5日）" }; // v0.4.24・v0.4.25
    if (c3 && !/カバネリ|ヴァルヴレイヴ2|東京喰種|戦国乙女5/.test(x.model || "") && has(x.rk_s30) && x.rk_s30 <= 0.2) return { tier: "super", label: "★★超本命", reason: "前3日粘られ凹み＋前30日ワースト20%" }; // v0.4.26
    if (c3) return { tier: "star", label: "★本命", reason: "前3日粘られ凹み" };
    if (x.is33Slide) return { tier: "star", label: "★本命", reason: "3*3隣スライド" };
    const hot5 = has(x.rk_s5) && x.rk_s5 > 0.75;
    const sue = x.same1 && x.p1clean === "clean";
    const rbL = x.same1 && has(x.rk_p1rb) && x.rk_p1rb > 0.75 && x.p1 && x.p1.s <= 0 && (x.p1.g || 0) >= 2000;
    if (x.top1_s7 || hot5 || sue || rbL || x.isMtdHot) return { tier: "back", label: "▽後回し", reason: x.top1_s7 ? "前7日1位" : sue ? "昨日高設定っぽい" : rbL ? "昨日高RB不発" : hot5 ? "前5日好調" : "今月出しすぎ" };
    if (/カバネリ/.test(x.model || "") && (x.lose || 0) >= 4) return { tier: "star", label: "★本命", reason: `カバネリ${x.lose}連敗` }; // v0.4.25
    return none;
  }
  if (x.cat === "jug") {
    const p1 = x.same1 ? x.p1 : null, p2 = p1 ? x.p2 : null;
    if (p2 && p1.s <= -1000 && p2.s <= -1000 && (p1.g || 0) >= 4000 && (p2.g || 0) >= 4000) return { tier: "star", label: "★本命", reason: "2日続けて凹み粘り" }; // v0.4.25
    if ((x.lose || 0) >= 6 && (x.nmModel || 0) >= 6) return { tier: "star", label: "★本命", reason: `${x.lose}連敗` }; // v0.4.25：6台以上の機種だけ
    if (p1 && p1.s <= -1500 && (p1.g || 0) >= 4500) return { tier: "star", label: "★本命", reason: "昨日大凹み粘り" }; // v0.4.25
    if (x.is33Slide) return { tier: "star", label: "★本命", reason: "3*3隣スライド" };
    const relLucky = x.same1 && x.p1 && x.p1.s > 0 && (x.p1.g || 0) >= 2500 && has(x.rk_p1bb) && x.rk_p1bb > 0.75 && has(x.rk_p1rb) && x.rk_p1rb <= 0.5;
    const mj5Cold7 = /マイジャグラーV(?!I)/.test(x.model || "") && !/Ⅵ/.test(x.model || "") && has(x.rk_s7) && has(x.rk_g7) && x.rk_s7 <= 0.25 && x.rk_g7 >= 0.67;
    if (relLucky || mj5Cold7) return { tier: "back", label: "▽後回し", reason: relLucky ? "昨日BB偏りの勝ち" : "前7日凹み×高稼働" };
    if (p1 && p1.s >= 1000 && p1.s <= 3000) return { tier: "back", label: "▽後回し", reason: "昨日中勝ち" }; // v0.4.25
    if (has(x.rk_g14) && x.rk_g14 <= 0.2) return { tier: "back", label: "▽後回し", reason: "2週間あまり回されていない" }; // v0.4.25
    if (has(x.rk_s21) && x.rk_s21 <= 0.2) return { tier: "star", label: "★本命", reason: "前21日の差枚ワースト20%" }; // v0.4.26（▽に当たらなかった台だけ）
    return none;
  }
  if (x.cat === "oki") { // v0.4.25：沖ドキ系は前日1日で分かれる
    const p1 = x.same1 ? x.p1 : null;
    if (p1 && ((p1.s <= -1500 && (p1.g || 0) >= 3500) || p1.s <= -2000)) return { tier: "star", label: "★本命", reason: p1.s <= -2000 ? "昨日大負け" : "昨日大凹み粘り" };
    if (p1 && p1.s >= 2000) return { tier: "back", label: "▽後回し", reason: "昨日大勝ち" };
    return none;
  }
  return none;
}
// v0.4.24：カバネリ・VVV2・喰種・SAO2・乙女5は、予想勝率の上限を 47.9%（＝Bまで）にする。S・Aを出さない
//   12/21エクスポートのバックテスト（6/17〜12/20、この5機種 15,190台日）：今のAランク 38.5%（916台）・Sランク 29%（31台）が Bランク 42.4% より低かった（10/27以降もA 37.1% < B 40.0%）。
//   この5機種でA・Sの台のうち勝てていたのは★★超本命（44%）くらいで、ほかは36〜38%。上限を付けても全体の勝率AUCは 0.5908→0.5913、5機種の中は 0.5352 で変わらない。
//   グラビ案A（0.45倍に縮める＋本命の加点）は手元でAが42.6%（指示書47.5%）、5機種の中のAUCが0.5329に下がったので、もっと単純なこちらにした
export const AT5_RE = /カバネリ|ヴァルヴレイヴ2|東京喰種|ソードアート|戦国乙女5/;
export const AT5_CAP = 0.479;
export function slotAdjOf(x, { strongT, wdT }) {
  let a = 0; const why = [];
  const add = (v, t) => { a += v; why.push(t); };
  if (x.sao) {
    if (x.rk_s5 !== undefined) { if (x.rk_s5 <= 0.25) add(-0.045, "SAO2前5日凹み"); else if (x.rk_s5 <= 0.75) add(0.03, "SAO2前5日中盤"); }
  } else if (x.cat === "at") {
    if (x.rk_s3 !== undefined && x.rk_g3 !== undefined && x.rk_s3 <= 0.25 && x.rk_g3 >= 0.67) add(0.022, "粘られ凹み");
    if (x.rk_g1 !== undefined && x.rk_s1 !== undefined && x.rk_g1 <= 0.5 && x.rk_s1 > 0.5) add(-0.01, "即ヤメ勝");
    if (!strongT && (wdT === 4 || wdT === 5) && x.rk_s7 !== undefined && x.rk_g7 !== undefined && x.rk_s7 <= 0.25 && x.rk_g7 >= 0.67) add(0.02, "木金の前7日凹み");
  } else if (x.cat === "jug") {
    if (x.rk_g1 !== undefined && x.rk_s1 !== undefined && x.rk_g1 > 0.5 && x.rk_s1 > 0.5) add(-0.01, "前日出し切り");
    if (x.lose >= 6 && (x.nmModel || 0) >= 6) add(0.03, "6連敗+"); // v0.4.25：5台以下の機種の6連敗は −4.7pt（81台日）なので補正しない
  }
  if (!strongT && wdT === 5 && x.rk_s7 !== undefined && x.rk_s7 > 0.75) add(-0.025, "金曜の前7日好調");
  return { adj: a, why };
}
// 予想対象日のピックアップ（最新日に記録のある台だけ）
export const CAREER_MIN_DAYS = 60, CAREER_FLAG_DAYS = 100; // 通算成績を比べる最少日数／「機種内1位」を出す最少日数
export function scoreSymbolPickupToday(ctx, learned, closedSet, noDataSet) {
  const n = ctx.dates.length;
  if (!n) return { target: null, list: [] };
  const lastDi = n - 1;
  const target = nextOpenDate(ctx.dates[lastDi], closedSet, noDataSet);
  const list = [];
  ctx.machines.forEach((m) => {
    const i = m.recs.length - 1;
    if (i < 0 || m.recs[i].di !== lastDi) return;
    const items = [];
    patternKeysAt(ctx, m, i, target).forEach((p) => {
      const w = learned.weights.get(p.key);
      if (w) items.push({ ...w, label: p.label });
    });
    const points = items.reduce((a, it) => a + it.points, 0);
    items.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
    const tg = ctx.targetsOn ? [...ctx.targetsOn(target).entries()].filter(([, set]) => set.has(m.modelKey)).map(([E]) => E) : [];
    // v0.4.19：前3日の差枚（3日とも続けてデータがある時だけ）と、台の通算成績
    let slump3 = null;
    if (i >= 2 && m.recs[i - 1].di === lastDi - 1 && m.recs[i - 2].di === lastDi - 2 && [0, 1, 2].every((k) => m.recs[i - k].s !== null && m.recs[i - k].s !== undefined)) slump3 = m.recs[i].s + m.recs[i - 1].s + m.recs[i - 2].s;
    const done = m.recs.filter((r) => r.s !== null && r.s !== undefined);
    const career = done.length ? { n: done.length, win: done.filter((r) => r.s > 0).length / done.length, avg: done.reduce((a, r) => a + r.s, 0) / done.length } : null;
    // v0.4.21：直近 k 日（データのある日）の差枚・G数の合計、前日、連敗数
    const okr = m.recs.filter((r) => r.s !== null && r.s !== undefined && !(r.g === 0 && r.s === 0));
    const sumK = (k, f) => (okr.length >= k ? okr.slice(-k).reduce((a, r) => a + (f(r) ?? 0), 0) : null);
    let lose = 0;
    for (let j = okr.length - 1; j >= 0; j--) { if (okr[j].s > 0) break; lose += 1; if (j > 0 && dayGap(okr[j - 1].date, okr[j].date) > 3) break; }
    const p1 = okr.length && okr[okr.length - 1].di === lastDi ? okr[okr.length - 1] : null;
    list.push({ key: m.key, no: m.no, model: m.model, modelKey: m.modelKey, targetEvents: tg, points, grade: symbolPointsToGrade(points), items, lastSym: m.recs[i].sym, lastExp: m.recs[i].exp, slump3, career,
      s1: p1 ? p1.s : null, g1: p1 ? p1.g : null, p1, s3: sumK(3, (r) => r.s), g3: sumK(3, (r) => r.g), s5: sumK(5, (r) => r.s), g5: sumK(5, (r) => r.g), s7: sumK(7, (r) => r.s), g7: sumK(7, (r) => r.g), lose,
      same1: !!(p1 && target && dayGap(p1.date, target) <= 3), p1bb: p1 ? p1.bb ?? null : null, p1rb: p1 ? p1.rb ?? null : null,
      s10: sumK(10, (r) => r.s), g10: sumK(10, (r) => r.g),
      s21: okr.length >= 10 ? okr.slice(-21).reduce((a, r) => a + r.s, 0) : null, s30: okr.length >= 15 ? okr.slice(-30).reduce((a, r) => a + r.s, 0) : null,
      g14: okr.length >= 7 ? okr.slice(-14).reduce((a, r) => a + (r.g ?? 0), 0) / Math.min(14, okr.length) : null,
      p2: okr.length >= 2 && p1 && dayGap(okr[okr.length - 2].date, p1.date) <= 3 ? okr[okr.length - 2] : null,
      mtd: (() => { if (!target || parseInt(target.slice(8, 10), 10) < 10) return null; const ym = target.slice(0, 7); const xs = okr.filter((r) => r.date && r.date.slice(0, 7) === ym && r.date < target); return xs.length >= 7 ? xs.reduce((a, r) => a + r.s, 0) : null; })() });
  });
  // v0.4.19：同じ機種の中での位置付け。前3日の凹み（下位1/4）・好調（上位1/4）と、通算成績の機種内1位
  //   12/15解析：同じ機種の中で前3日の凹み下位1/4は勝率41.2%・大勝ち21.2%・平均+33枚、上位1/4は39.0%・18.9%・−34枚（AUC 0.517、前半後半とも同じ向き）。
  const byM = new Map(); list.forEach((x) => { if (!byM.has(x.modelKey)) byM.set(x.modelKey, []); byM.get(x.modelKey).push(x); });
  // v0.4.22：機種ごとのRB確率（前日までの全台の合計RB÷合計G。★本命／▽後回しの「昨日高設定」判定用）
  const rbAgg = new Map(); ctx.machines.forEach((m) => m.recs.forEach((r) => { if (!(r.g > 0) || r.rb === null || r.rb === undefined || r.src === "m") return; const a = rbAgg.get(m.modelKey) || [0, 0]; a[0] += r.rb; a[1] += r.g; rbAgg.set(m.modelKey, a); }));
  const baseRbOf = (mk) => { const a = rbAgg.get(mk); return a && a[1] ? a[0] / a[1] : null; };
  byM.forEach((xs) => {
    // v0.4.21：同じ機種の中での順位（0〜1。4台以上の時だけ）
    ["s1", "g1", "s3", "g3", "s5", "g5", "s7", "g7", "s10", "g10", "g14", "s21", "s30", "p1bb", "p1rb", "mtd"].forEach((c) => {
      const v = xs.filter((x) => x[c] !== null && x[c] !== undefined);
      if (v.length < 4) return;
      [...v].sort((a, b) => a[c] - b[c] || a.no - b.no).forEach((x, k) => { x[`rk_${c}`] = (k + 0.5) / v.length; });
    });
    const s7v = xs.filter((x) => x.s7 !== null && x.s7 !== undefined);
    if (s7v.length >= 4) { const mx = Math.max(...s7v.map((x) => x.s7)); s7v.forEach((x) => { x.top1_s7 = x.s7 === mx; }); }
    xs.forEach((x) => {
      const cat = modelCategoryOf(x.model), sao = /ソードアート/.test(x.model || "");
      x.cat = cat; x.sao = sao; x.badges = [];
      if (sao) { if (x.rk_s5 !== undefined) x.slumpTag = x.rk_s5 <= 0.25 ? "SAO2凹み避け" : x.rk_s5 <= 0.75 ? "SAO2中盤" : "好調"; }
      else if (x.rk_s3 !== undefined) {
        if (x.rk_s3 <= 0.25) x.slumpTag = cat === "at" && x.rk_g3 !== undefined ? (x.rk_g3 >= 0.67 ? "粘られ凹み" : "凹み") : "凹み";
        else if (x.rk_s3 > 0.75) x.slumpTag = "好調";
      }
      if (cat === "jug" && x.lose >= 6 && xs.length >= 6) x.badges.push("6連敗+");
      if (cat === "jug" && x.p1 && x.p1.g >= 3000 && (x.p1.rb ?? 0) / x.p1.g <= 1 / 380 && x.p1.s >= 1000) x.badges.push("昨日誤爆");
      if (cat === "at" && !sao && x.rk_g1 !== undefined && x.rk_s1 !== undefined && x.rk_g1 <= 0.5 && x.rk_s1 > 0.5) x.badges.push("即ヤメ勝");
      x.p1clean = x.same1 && x.p1 ? cleanLikeForTier(x.p1, x.model, baseRbOf(x.modelKey)) : null;
    });
    // v0.4.23：3*3の日の「昨日高設定っぽい台の同じ列の両隣」と、強い日の「列の角にある機種の端の台」
    const tEvs = target && ctx.eventsOn ? ctx.eventsOn(target) : [];
    const is33 = tEvs.includes("3*3"), is82 = tEvs.includes("8のつく日") || tEvs.includes("2のつく日");
    const byNo = new Map(xs.map((x) => [x.no, x]));
    const nos = xs.map((x) => x.no); const minNo = Math.min(...nos), maxNo = Math.max(...nos);
    xs.forEach((x) => {
      const L = tamayaRowLayout(x.no);
      const sue = (y) => !!(y && y.same1 && y.p1clean === "clean");
      x.is33Slide = is33 && xs.length >= 4 && !sue(x) && (sue(byNo.get(L.leftDai)) || sue(byNo.get(L.rightDai)));
      x.is82CornerEnd = is82 && xs.length >= 4 && (x.no === minNo || x.no === maxNo) && L.isRowEdge;
      x.isMtdHot = x.rk_mtd !== undefined && x.rk_mtd > 0.75;
      x.nmModel = xs.length;
      if (x.cat === "jug" && L.pos === 0 && L.rowLen >= 6) x.badges.push("通路側角");
      if (x.is82CornerEnd && (x.cat === "at" || x.cat === "jug") && !x.sao) x.badges.push("強日列角端");
      x.seat = computeSeatTier(x);
    });
    const cs = xs.filter((x) => x.career && x.career.n >= CAREER_MIN_DAYS);
    if (cs.length >= 4) {
      const mw = cs.reduce((a, x) => a + x.career.win, 0) / cs.length;
      const best = [...cs].sort((a, b) => b.career.avg - a.career.avg)[0];
      if (best.career.n >= CAREER_FLAG_DAYS && best.career.win - mw >= 0.05 && best.career.avg > 0) best.careerTop = { diff: best.career.win - mw, of: cs.length };
    }
  });
  list.sort((a, b) => b.points - a.points || a.no - b.no);
  return { target, lastDate: ctx.dates[lastDi], list };
}

// ---- 機種ページの分析（プラザ2から移植）----
export const EMPTY = Object.freeze([]);
export function pearsonCorrelation(xs, ys) {
  const n = xs.length;
  if (n < 8) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; num += dx * dy; dx2 += dx * dx; dy2 += dy * dy; }
  if (!dx2 || !dy2) return null;
  return num / Math.sqrt(dx2 * dy2);
}
export function buildTrailingPairs(series, w) {
  const pairs = [];
  for (let k = w - 1; k < series.length - 1; k++) {
    let sum = 0;
    for (let j = k - w + 1; j <= k; j++) sum += series[j].sada;
    pairs.push({ trailingSum: sum, nextSada: series[k + 1].sada, nextDate: series[k + 1].date });
  }
  return pairs;
}
export function findBestThresholds(pairs, minSample = 5, baseRate = 0.5) {
  if (pairs.length < minSample) return null;
  const ts = Array.from(new Set(pairs.map((p) => p.trailingSum))).sort((a, b) => a - b);
  let bestAbove = null, bestBelow = null;
  const evalSet = (arr) => ({ winRate: arr.filter((p) => p.nextSada > 0).length / arr.length, avgNext: arr.reduce((a, p) => a + p.nextSada, 0) / arr.length });
  ts.forEach((T) => {
    const above = pairs.filter((p) => p.trailingSum >= T);
    if (above.length >= minSample) {
      const e = evalSet(above);
      if (e.winRate > baseRate && (!bestAbove || e.winRate > bestAbove.winRate || (e.winRate === bestAbove.winRate && above.length > bestAbove.sampleSize))) bestAbove = { threshold: T, sampleSize: above.length, ...e };
    }
    const below = pairs.filter((p) => p.trailingSum <= T);
    if (below.length >= minSample) {
      const e = evalSet(below);
      if (e.winRate > baseRate && (!bestBelow || e.winRate > bestBelow.winRate || (e.winRate === bestBelow.winRate && below.length > bestBelow.sampleSize))) bestBelow = { threshold: T, sampleSize: below.length, ...e };
    }
  });
  return { totalPairs: pairs.length, bestAbove, bestBelow };
}
export function computeBaseRate(series) {
  if (!series.length) return 0.5;
  return series.filter((x) => x.sada > 0).length / series.length;
}
// カテゴリ軸では1日の幅が0なので、隣の日まで広げて帯を見えるようにする
export function getBandRange(dateList, date) {
  const i = dateList.indexOf(date);
  if (i === -1) return null;
  if (i < dateList.length - 1) return { x1: date, x2: dateList[i + 1] };
  if (i > 0) return { x1: dateList[i - 1], x2: date };
  return { x1: date, x2: date };
}

// ウォークフォワード・バックテスト（前日までのデータだけで学習→翌日の結果と照合）
// 結果の記号は全期間で作った ctx の記号を正解として使う。
export function walkForwardBacktest(pageDays, opts, closedSet, warmup = 20) {
  const full = buildSymbolContext(pageDays, opts);
  const truth = new Map();
  full.machines.forEach((m) => m.recs.forEach((r) => truth.set(`${m.key}@${r.date}`, r)));
  const byGrade = {};
  for (let t = warmup; t + 1 < pageDays.length; t++) {
    const sub = pageDays.slice(0, t + 1);
    const ctx = buildSymbolContext(sub, opts);
    const learned = learnSymbolPatternWeights(ctx);
    const actualNext = pageDays[t + 1].date;
    if (full.gapBefore[t + 1]) continue; // データなしの日をまたぐ予想は採点しない
    ctx.machines.forEach((m) => {
      const i = m.recs.length - 1;
      if (i < 0 || m.recs[i].di !== t) return;
      let pts = 0;
      patternKeysAt(ctx, m, i, actualNext).forEach((p) => { const w = learned.weights.get(p.key); if (w) pts += w.points; });
      const tr = truth.get(`${m.key}@${actualNext}`);
      if (!tr || tr.sym === "－") return;
      const g = symbolPointsToGrade(pts);
      if (!byGrade[g]) byGrade[g] = { n: 0, good: 0, win: 0 };
      byGrade[g].n += 1;
      if (isGood(tr.sym)) byGrade[g].good += 1;
      if (tr.s > 0) byGrade[g].win += 1;
    });
  }
  return byGrade;
}

// =============================================================================
// ここから画面（React）
// =============================================================================
// =============================================================================
// v0.4.0：今日の見通し（10/16の全データ分析の結果をアプリに反映）
// 数字は固定で書かず、民レポから毎回計算する（データが増えると自動で更新される）。
// =============================================================================
function ovrDayAvg(day) {
  let tot = 0, n = 0;
  (day.modelRows || []).forEach((r) => { if (r.total && r.avgSada !== null && r.avgSada !== undefined) { tot += r.avgSada * r.total; n += r.total; } });
  return n ? tot / n : null;
}
// 店の「直近3日」の出方の位置。その日までのデータだけで上位25%＝hi・下位25%＝lo（後から知った数字は使わない）
export function buildStoreLevel(ovrByDate) {
  const dates = Object.keys(ovrByDate || {}).sort();
  const avg = dates.map((d) => ovrDayAvg(ovrByDate[d]));
  const level = {};
  const l3 = {};
  const seen = [];
  dates.forEach((d, i) => {
    if (i < 2 || avg[i] === null || avg[i - 1] === null || avg[i - 2] === null) return;
    const v = (avg[i] + avg[i - 1] + avg[i - 2]) / 3;
    l3[d] = v;
    seen.push(v);
    if (seen.length >= 20) {
      const s = [...seen].sort((a, b) => a - b);
      level[d] = v >= quantile(s, 0.75) ? "hi" : v <= quantile(s, 0.25) ? "lo" : "mid";
    }
  });
  return { level, l3, fn: (d) => level[d] || null };
}

// v0.4.1：ピックアップの点数で勝率の差がほぼ出ていない機種（10/25のバックテスト＝前日までのデータで翌日を予想して確かめた結果）
// 新しいデータで再確認したら書き換える。キーは機種名（照合後）
export const PICKUP_RELIABILITY = {
  // v0.4.13：10/28のバックテスト（全11ページ・前日までで予想・148日）で更新。（ ）は勝ち台の当て分け（AUC、0.5＝当てずっぽう）
  "L東京喰種": "喰種はランクによる勝率の差がほぼ出ていません（A38〜D40%、E30%。0.517）。台の点数で台を選ぶ力も無いので、Eを避ける程度に使ってください。強い日でも勝率は上がりません（強い日40%・普通41%）。",
  "スロット ソードアート・オンラインⅡ": "SAO2はランクによる勝率の差が出ていません（A43〜E36%。0.530）。強い日は予想が高く出がち（予想46%→実際40%）。12/14の解析（10/27以降）でもランクの効き目は0.505でした。",
  "スマスロモンキーターンV": "モンキーはランクによる勝率の差が小さめです（A43〜E37%。0.527）。",
  "Lパチスロ革命機ヴァルヴレイヴ": "VVVはランクによる勝率の差がほぼ出ていません（A41〜E36%。0.516）。",
  "Lパチスロ革命機ヴァルヴレイヴ2": "VVV2はランクの差が小さめです（A46%・B〜D38〜39%・E33%。0.527）。Eを避ける程度に使ってください。",
  "L戦国乙女5 業火を穿つ宿焔の双刃": "乙女はランクの差が小さめです（A47〜D40%・E33%。0.528）。強い日でも勝率は上がらず（強い日39%・普通40%）、予想は高く出がちです。",
  "Lスマスロ北斗の拳": "北斗はランクの差が小さめです（A46〜D41%・E35%。0.531）。ただし強い日（8・2）は機種ごと強く、強い日48.6%・+461枚（8のつく日51%）。強い日のAT機なら北斗が一番です（💪）。",
  "スマスロ獣王": "獣王はデータが10/9からの18日分しかなく、予想勝率が出せないため台の点数だけでランクが付いています。2〜3週間たまるまで参考程度に。",
};
// v0.4.4：その週（月曜始まり）の、前日までの「回され方」。店が1週間ごとにオススメ機種を変えているため。
//   回され方＝log(機種の平均G ÷ その日の店全体の平均G) から、機種のいつもとその日の全体を差し引いたもの。
//   予想日より前の同じ週の日だけで平均（月曜は前の週の情報を使わない）。上位20%＝hot・下位20%＝cold。
export function weekStartOf2(d) { const x = new Date(d + "T00:00:00Z"); const k = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - k); return x.toISOString().slice(0, 10); }
export function buildWeekPlay(ovrByDate, resolve, opts = {}) {
  const skip = opts.skip || null; // v0.4.15：(日, 機種) が true の日は、その機種の週平均に入れない（イベント対象日・強い日など）
  const R = resolve || ((x) => x);
  const dates = Object.keys(ovrByDate || {}).sort();
  const gi = new Map(); // date -> Map(key -> value)
  const sum = new Map(), cnt = new Map();
  dates.forEach((d) => {
    const rows = (ovrByDate[d].modelRows || []).filter((r) => !r.isVariety && r.total >= 3 && r.avgGsu > 0);
    let G = 0, N = 0; rows.forEach((r) => { G += r.avgGsu * r.total; N += r.total; });
    if (!N) return;
    const m = new Map();
    rows.forEach((r) => { const k = R(r.name); const v = Math.log(r.avgGsu / (G / N)); m.set(k, v); sum.set(k, (sum.get(k) || 0) + v); cnt.set(k, (cnt.get(k) || 0) + 1); });
    gi.set(d, m);
  });
  // 機種のいつもを引き、その日の全体を引く
  gi.forEach((m) => {
    m.forEach((v, k) => m.set(k, v - sum.get(k) / cnt.get(k)));
    const vals = [...m.values()]; const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    m.forEach((v, k) => m.set(k, v - mean));
  });
  const cache = new Map(); const detail = new Map();
  const priorOf = (k, target) => {
    const ck = `${k}@${target}`;
    if (cache.has(ck)) return cache.get(ck);
    const ws = weekStartOf2(target); let t = 0, n = 0;
    for (let x = ws; x < target; x = addDays(x, 1)) { const v = gi.get(x) && gi.get(x).get(k); if (v !== undefined && !(skip && skip(x, k))) { t += v; n += 1; } }
    const out = n ? t / n : null;
    detail.set(ck, n);
    cache.set(ck, out);
    return out;
  };
  // しきい値：過去の「前日までの週平均」の分布（上位20%・下位20%）
  const all = [];
  dates.forEach((d) => { const m = gi.get(d); if (!m) return; m.forEach((_, k) => { const p = priorOf(k, d); if (p !== null) all.push(p); }); });
  all.sort((a, b) => a - b);
  const hi = all.length >= 50 ? quantile(all, 0.8) : null, lo = all.length >= 50 ? quantile(all, 0.2) : null;
  const level = (k, target) => { if (hi === null) return null; const p = priorOf(k, target); return p === null ? null : p >= hi ? "hot" : p <= lo ? "cold" : null; };
  const daysOf = (k, target) => { priorOf(k, target); return detail.get(`${k}@${target}`) || 0; };
  // 範囲 [from, to) のその機種の平均と日数（終わった週を日曜まで数える用）
  const rangeOf = (k, from, to) => { let t = 0, n = 0; for (let x = from; x < to; x = addDays(x, 1)) { const v = gi.get(x) && gi.get(x).get(k); if (v !== undefined && !(skip && skip(x, k))) { t += v; n += 1; } } return { v: n ? t / n : null, n }; };
  return { priorOf, level, hi, lo, daysOf, rangeOf };
}
// v0.4.21：今週のおすすめ予想用。機種の平均G数 ÷ その機種の直近30日（その日より前）の中央値。
//   12/15エクスポートで確認（上位20%の機種の残りの日の勝率−直近30日の勝率、ほかの機種との差、週ごとのブートストラップ）：
//   月→火〜日 +3.1pt（今までの物差し+3.0）、月火→水〜日 +3.3pt（今まで+2.6）、月火水→木〜日 +1.8pt（今まで+1.5）。
//   2週前の週に上位15%だった機種は、今週 +2.1pt（前半+0.9／後半+3.4、31週）。1週前・3週前・4週前は差なし。
export function buildWeekPlay30(ovrByDate, resolve, opts = {}) {
  const skip = opts.skip || null;
  const R = resolve || ((x) => x);
  const dates = Object.keys(ovrByDate || {}).sort();
  const hist = new Map(); const ratio = new Map(); // date -> Map(key -> g / 直近30日中央値)
  dates.forEach((d) => {
    const m = new Map();
    (ovrByDate[d].modelRows || []).forEach((r) => {
      if (r.isVariety || !(r.total >= 3) || !(r.avgGsu > 0)) return;
      const k = R(r.name); const h = hist.get(k) || [];
      const w = h.slice(-30);
      if (w.length >= 3) { const s = [...w].sort((a, b) => a - b); const mid = s.length >> 1; const med = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2; m.set(k, r.avgGsu / med); }
      h.push(r.avgGsu); hist.set(k, h);
    });
    ratio.set(d, m);
  });
  const rangeOf = (k, from, to) => { let t = 0, n = 0; for (let x = from; x < to; x = addDays(x, 1)) { const v = ratio.get(x) && ratio.get(x).get(k); if (v !== undefined && !(skip && skip(x, k))) { t += v; n += 1; } } return { v: n ? t / n : null, n }; };
  // 週（月〜日）全体で上位15%だった機種
  const topOfWeek = (ws) => { const vals = []; const keys = new Set(); for (let x = ws; x < addDays(ws, 7); x = addDays(x, 1)) { const m = ratio.get(x); if (m) m.forEach((_, k) => keys.add(k)); } keys.forEach((k) => { const r = rangeOf(k, ws, addDays(ws, 7)); if (r.v !== null) vals.push([k, r.v]); }); if (vals.length < 10) return new Set(); const s = vals.map((x) => x[1]).sort((a, b) => a - b); const thr = quantile(s, 0.85); return new Set(vals.filter((x) => x[1] >= thr).map((x) => x[0])); };
  return { rangeOf, topOfWeek };
}
export const SHUYAKU_MIN_N = 7;
export const SHUYAKU_MIN_RATE = 0.8;
export const SHUYAKU_MIN_AVG = 1000;
// 主役機種：その日ほぼ全台が勝った機種（7台以上・8割以上が勝ち・1台平均+1000枚以上）
// v0.4.18：全台系（4台以上・8割以上が勝ち・1台平均+500枚以上）。主役より少しゆるい定義（12/15解析で使ったもの）
export const ZEN_MIN_N = 4, ZEN_MIN_RATE = 0.8, ZEN_MIN_AVG = 500;
export const isZenRow = (r) => !r.isVariety && r.total >= ZEN_MIN_N && r.wins !== null && r.wins !== undefined && r.wins / r.total >= ZEN_MIN_RATE && (r.avgSada ?? -1e9) >= ZEN_MIN_AVG;
// v0.4.18：イベントごとの「全台系になりやすい機種」。そのイベントの過去の全台系率を、全日の全台系率へ2回分寄せて順位を付ける
//   12/15解析（前日までで予想）：8のつく日は1位の機種の勝率69%・全台系50%（18回、前半後半とも効く）。2のつく日は勝率60%・全台系17%（見通しとほぼ同じ）。
export function zenFavorites({ ovr, dates, event, eventsOn, resolve, top = 3, minZ = 2 }) {
  const R = resolve || ((x) => x);
  const all = {}, ev = {};
  dates.forEach((d) => {
    const on = eventsOn(d).includes(event);
    (ovr[d].modelRows || []).forEach((r) => {
      if (r.isVariety || !r.total || r.total < ZEN_MIN_N || r.wins === null || r.wins === undefined) return;
      const k = R(r.name); const z = isZenRow(r) ? 1 : 0;
      all[k] = all[k] || { z: 0, n: 0, name: r.name }; all[k].z += z; all[k].n += 1; all[k].name = r.name;
      if (on) { ev[k] = ev[k] || { z: 0, n: 0 }; ev[k].z += z; ev[k].n += 1; }
    });
  });
  const lastD = dates[dates.length - 1];
  const nowKeys = new Set((ovr[lastD] ? ovr[lastD].modelRows : []).filter((r) => !r.isVariety && r.total >= ZEN_MIN_N).map((r) => R(r.name)));
  const nEv = dates.filter((d) => eventsOn(d).includes(event)).length;
  const list = Object.keys(ev).filter((k) => nowKeys.has(k) && ev[k].z >= minZ).map((k) => { // v0.4.19：1回だけの全台系は出さない
    const a = all[k].n ? all[k].z / all[k].n : 0;
    return { key: k, name: all[k].name, zen: ev[k].z, n: ev[k].n, score: (ev[k].z + a * 2) / (ev[k].n + 2) };
  }).sort((x, y) => y.score - x.score).slice(0, top);
  return { event, days: nEv, list };
}
// v0.4.19：イベントの「ジャグラーの日／締める日」。そのイベントの日（強い日を除く）のジャグラーの勝率を、ほかの普通の日と比べる
//   12/15解析：玉ピーカード +9.2pt、めじるしチャーム −8.4pt、アクスタ −8.6pt、極誓 −7.1pt（ほかの普通の日との差）。
export function jugglerCharacter({ ovr, dates, event, eventsOn, isStrong }) {
  const strongOf = isStrong || ((d) => eventsOn(d).some((e) => /8のつく日|2のつく日/.test(e)));
  let wE = 0, tE = 0, wO = 0, tO = 0, nE = 0;
  dates.forEach((d) => {
    if (strongOf(d)) return;
    const on = eventsOn(d).includes(event); let w = 0, t = 0;
    (ovr[d].modelRows || []).forEach((r) => { if (r.isVariety || !/ジャグ/.test(r.name) || !r.total || r.wins === null || r.wins === undefined) return; w += r.wins; t += r.total; });
    if (!t) return;
    if (on) { wE += w; tE += t; nE += 1; } else { wO += w; tO += t; }
  });
  if (!tE || !tO) return null;
  return { n: nE, rate: wE / tE, other: wO / tO, diff: wE / tE - wO / tO };
}
export function isZoromeDay(d) { return d.slice(5, 7) === d.slice(8, 10); }
export function shuyakuOf(day, resolve) {
  return (day.modelRows || []).filter((r) => !r.isVariety && r.total >= SHUYAKU_MIN_N && r.wins !== null && r.wins / r.total >= SHUYAKU_MIN_RATE && (r.avgSada ?? -1e9) >= SHUYAKU_MIN_AVG)
    .map((r) => ({ key: resolve(r.name), name: r.name, wins: r.wins, total: r.total, avg: r.avgSada }));
}

// v0.4.10：見通しの「学習モデル」（v3メモ§5の線形版＝Ridge回帰）。係数は固定せず、予想日より前の民レポだけで毎回学び直す。
//   単位は（日, 機種）・その日3台以上（v3は5台以上）。目標はその機種のその日の勝率。材料は全部「その日より前」から作る。
//   10/28の検証（6/17〜10/26、前日までで学習、毎日1位の機種の勝率）：5台以上の機種 52.3%（前半52.7／後半51.9）、旧見通し49.1%（後半46.9）。
//   3〜4台の機種も含めると 58.1%（旧57.8%）。少ない台数の機種は勝率が大きく振れるので、新旧とも高く出る。
export const LIN_MIN_DATES = 45;
// v0.4.10：強い日（8・2のつく日）に初当たりが良くなるAT機（v3メモ§6、10/28に手元で再確認。日単位のブートストラップ95%範囲）
//   スマスロ北斗の拳 +6.2%（+2〜+11%、前半+2.7／後半+12.7）、真打 吉宗 +5.2%（+2〜+8%、前半+6.2／後半+4.1）。
//   カバネリ+1.7%・モンキー+1.6%・喰種+0.3%・北斗転生2 −0.8%は偶然と区別がつかない。
export const STRONG_HIT_MODELS = [
  { match: /^(?!.*転生).*北斗の拳/, label: "強い日は初当たり+10%・勝率57%（10/27以降も再現）" },
  { match: /吉宗/, label: "強い日は勝率が上がる（初当たりの差は10/27以降は無し）" },
];     // 学習に使う日数がこれ未満なら使わない（旧見通しのまま）
export const LIN_ALPHA = 10;
export let LIN_MIN_N = 3;           // 学習に使う（日, 機種）の最少台数。v3は5台だが、見通しに並ぶ3〜4台の機種も同じ物差しにするため3（5台以上の予想は相関0.995で変わらない）
export function setLinMinN(v) { LIN_MIN_N = v; } // テスト用
export const LIN_HERO = 0.65;        // 主役日（機種の勝率65%以上）
export const LIN_SHRINK = 5;         // イベント別・末尾別・曜日別の過去勝率を、いつもの勝率へ5日分縮める
function linSolve(A, b) { // ガウスの消去法（対称正定値）
  const n = b.length; const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const v = M[c][c]; if (Math.abs(v) < 1e-12) continue;
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / v; if (!f) continue; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => (Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]));
}
export function modelCategoryOf(name) {
  const s = String(name || "");
  if (/ジャグ/.test(s)) return "jug";
  if (/沖ドキ|ハナハナ|チバリヨ|ヤバチバ/.test(s)) return "oki";
  return "at";
}
export let LIN_VERSION = 2; export function setLinVersion(v) { LIN_VERSION = v; } // テスト用
export let LIN_ALPHA2 = 100; export function setLinAlpha2(v) { LIN_ALPHA2 = v; }
export function buildLinearOutlook(args) {
  return LIN_VERSION === 2 ? buildLinearOutlook2(args) : buildLinearOutlook1(args);
}
// v0.4.21 候補：指示書（12/17）の特徴量。すべて予想日より前の民レポだけで計算する
export function buildLinearOutlook2({ ovr, target, eventsOn, isStrong, isTargetOn, resolve, closedSet }) {
  const R = resolve || ((x) => x);
  const strongOf = isStrong || ((d) => eventsOn(d).some((e) => /8のつく日|2のつく日/.test(e)));
  const dates = Object.keys(ovr || {}).filter((d) => d < target).sort();
  if (dates.length < LIN_MIN_DATES) return null;
  const allD = [...dates, target];
  const dayAvg = dates.map((d) => ovrDayAvg(ovr[d]));
  const store3Of = {}, prevDateOf = {};
  allD.forEach((d, i) => { const w = dayAvg.slice(Math.max(0, i - 3), i).filter((v) => v !== null); store3Of[d] = w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; prevDateOf[d] = i ? allD[i - 1] : null; });
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const dayDiff = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
  const addD = (d, k) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
  // 機種ごとの日別
  const series = new Map();
  dates.forEach((d) => (ovr[d].modelRows || []).forEach((r) => {
    if (r.isVariety || !r.total || r.total < LIN_MIN_N || r.wins === null || r.wins === undefined) return;
    const k = R(r.name); if (!series.has(k)) series.set(k, []);
    series.get(k).push({ d, wr: r.wins / r.total, n: r.total, sada: r.avgSada ?? 0, g: r.avgGsu > 0 ? r.avgGsu : null, cat: modelCategoryOf(r.name), zen: r.total >= ZEN_MIN_N && r.wins / r.total >= ZEN_MIN_RATE && (r.avgSada ?? 0) >= ZEN_MIN_AVG ? 1 : 0 });
  }));
  // カテゴリ × イベントの勝ち台数（その日より前だけ）。cumulative snapshot per date
  const catSnap = {}, catDay = {};
  dates.forEach((d) => { const c = { jug: [0, 0], oki: [0, 0], at: [0, 0] }; (ovr[d].modelRows || []).forEach((r) => { if (r.isVariety || !r.total || r.wins === null || r.wins === undefined) return; const k = modelCategoryOf(r.name); c[k][0] += r.wins; c[k][1] += r.total; }); catDay[d] = c; });
  { const base = { jug: [0, 0], oki: [0, 0], at: [0, 0] }; const ev = {};
    allD.forEach((d) => {
      catSnap[d] = { base: JSON.parse(JSON.stringify(base)), ev: JSON.parse(JSON.stringify(ev)) };
      if (!catDay[d]) return;
      const evs = eventsOn(d); const keys = evs.length ? evs : [""];
      ["jug", "oki", "at"].forEach((c) => { base[c][0] += catDay[d][c][0]; base[c][1] += catDay[d][c][1]; keys.forEach((e) => { ev[e] = ev[e] || { jug: [0, 0], oki: [0, 0], at: [0, 0] }; ev[e][c][0] += catDay[d][c][0]; ev[e][c][1] += catDay[d][c][1]; }); });
    });
  }
  const catRecent = (d, c, m) => { const i = allD.indexOf(d); let w = 0, t = 0; allD.slice(Math.max(0, i - m), i).forEach((x) => { if (catDay[x]) { w += catDay[x][c][0]; t += catDay[x][c][1]; } }); return t ? w / t : null; };
  const evNames = new Set(); dates.forEach((d) => eventsOn(d).forEach((e) => evNames.add(e)));
  const EV = [...evNames];
  const isMT = (d) => { const w = weekdayOf(d); return w === 1 || w === 2; };
  const firstDate = dates[0];
  const rowFeat = (k, rows, i, d, nNow) => {
    const past = rows.slice(0, i); const wrs = past.map((x) => x.wr);
    const cat = rows[0].cat; const isNew = rows[0].d > firstDate;
    const wrs0 = isNew && past.length >= 2 ? wrs.slice(1) : wrs;
    const wr_all = wrs.length ? wrs.reduce((a, b) => a + b, 0) / wrs.length : null;
    const base = (wrs0.reduce((a, b) => a + b, 0) + 10 * 0.40) / (wrs0.length + 10);
    const win = (m, mp) => (wrs.length >= mp ? mean(wrs.slice(-m)) : null);
    const wr_30 = win(30, 5), wr_7 = win(7, 3), wr_3 = win(3, 1);
    const prev = past[past.length - 1];
    let gs30 = past.slice(-30).map((x) => x.g).filter((v) => v !== null); if (gs30.length < 3) gs30 = past.map((x) => x.g).filter((v) => v !== null);
    const gmed = median(gs30);
    const g3 = past.slice(-3).map((x) => x.g).filter((v) => v !== null);
    const g_rel1_30 = prev && prev.g !== null && gmed ? prev.g / gmed : null;
    const g_rel3_30 = g3.length && gmed ? mean(g3) / gmed : null;
    let since = null; for (let j = past.length - 1; j >= 0; j--) if (past[j].wr >= LIN_HERO) { since = past.length - j; break; }
    const ctx = (match) => { let s = 0, n = 0; past.forEach((x) => { if (match(x.d)) { s += x.wr; n += 1; } }); return (s + LIN_SHRINK * base) / (n + LIN_SHRINK); };
    const day = parseInt(d.slice(8, 10), 10), dd = day % 10, wd = weekdayOf(d), st = strongOf(d);
    const tEvs = eventsOn(d);
    const wr_ev_multi = tEvs.length ? mean(tEvs.map((e) => ctx((x) => eventsOn(x).includes(e)))) : ctx((x) => eventsOn(x).length === 0);
    const snap = catSnap[d]; const cb = snap.base[cat][1] ? snap.base[cat][0] / snap.base[cat][1] : 0.4;
    const evCat = (tEvs.length ? tEvs : [""]).map((e) => { const s = snap.ev[e] && snap.ev[e][cat]; const w = s ? s[0] : 0, t = s ? s[1] : 0; return (w + 100 * cb) / (t + 100); });
    const wr_ev_cat = mean(evCat);
    const allZ = past.length ? past.reduce((a, x) => a + x.zen, 0) / past.length : 0;
    let zen_rate_ev = allZ; // v0.4.22：イベント無しの日はその機種の全日全台系率
    if (tEvs.length && past.length) { zen_rate_ev = Math.max(...tEvs.map((e) => { const ex = past.filter((x) => eventsOn(x.d).includes(e)); const zc = ex.reduce((a, x) => a + x.zen, 0); return (zc + 2 * allZ) / (ex.length + 2); })); }
    let mt_rel30 = null;
    if (!isMT(d) && gmed) { const ws = weekStartOf2(d); const mt = past.filter((x) => x.d >= ws && isMT(x.d) && x.g !== null).map((x) => x.g); if (mt.length) mt_rel30 = mean(mt) / gmed; }
    const pd = prevDateOf[d];
    const afterClosed = !st && ((closedSet && closedSet.has(addD(d, -1))) || (pd && dayDiff(pd, d) >= 2)) ? 1 : 0;
    const f = {
      n: nNow, log_age: Math.log(1 + past.length), is_new_young: isNew && past.length <= 28 ? 1 : 0, base_shrunk: base,
      wr_30, wr_7, wr_3, wr_1: prev ? prev.wr : null,
      sada_3: past.length ? mean(past.slice(-3).map((x) => x.sada)) : null,
      g_rel1_30, g_rel3_30, unrewarded_3: g_rel3_30 !== null && wr_3 !== null ? (g_rel3_30 - 1) * Math.max(0, base - wr_3) : null,
      mom30: wr_30 !== null && wr_all !== null ? wr_30 - wr_all : null, mom3: wr_3 !== null && wr_all !== null ? wr_3 - wr_all : null, since_hero: since, // v0.4.22：引き算元を全過去日の素平均に（指示書12/17-2）
      wr_dd_sh: ctx((x) => parseInt(x.slice(8, 10), 10) % 10 === dd), wr_strong_sh: ctx((x) => strongOf(x) === st),
      wr_ev_multi, wr_ev_cat, wr_ev_cat_diff: wr_ev_cat - cb, zen_rate_ev,
      cat_wr_14: catRecent(d, cat, 14), cat_wr_30: catRecent(d, cat, 30), is_jug: cat === "jug" ? 1 : 0, is_oki: cat === "oki" ? 1 : 0,
      store3: store3Of[d], mt_rel30, strong: st ? 1 : 0, n_evs_norm: st ? 0 : tEvs.length, ev_target: isTargetOn && isTargetOn(d, k) ? 1 : 0,
      is_month_start: !st && day <= 5 ? 1 : 0, is_month_end: !st && day >= 26 ? 1 : 0, after_closed: afterClosed,
      is_sat: !st && wd === 6 ? 1 : 0, is_wed: !st && wd === 3 ? 1 : 0, is_mon: !st && wd === 1 ? 1 : 0,
    };
    const evs = new Set(tEvs); EV.forEach((e) => { f[`ev_${e}`] = evs.has(e) ? 1 : 0; });
    return f;
  };
  return fitLinear({ series, dates, target, rowFeat, alpha: LIN_ALPHA2 });
}
function fitLinear({ series, dates, target, rowFeat, alpha }) {
  const train = [], test = [];
  series.forEach((rows, k) => {
    rows.forEach((x, i) => { if (i >= 1) train.push({ k, d: x.d, y: x.wr, w: x.n, f: rowFeat(k, rows, i, x.d, x.n) }); });
    const last = rows[rows.length - 1];
    if (last && last.d === dates[dates.length - 1] && rows.length >= 2) test.push({ k, f: rowFeat(k, rows, rows.length, target, last.n) });
  });
  if (train.length < 200 || !test.length) return null;
  const keys = Object.keys(train[0].f);
  const med = {}, mu = {}, sd = {};
  keys.forEach((c) => { const v = train.map((t) => t.f[c]).filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b); med[c] = v.length ? v[Math.floor(v.length / 2)] : 0; });
  const val = (f, c) => { const x = f[c]; return x === null || x === undefined || !Number.isFinite(x) ? med[c] : x; };
  const W = train.reduce((a, t) => a + t.w, 0);
  keys.forEach((c) => { let m = 0; train.forEach((t) => { m += t.w * val(t.f, c); }); m /= W; let v = 0; train.forEach((t) => { v += t.w * (val(t.f, c) - m) ** 2; }); mu[c] = m; sd[c] = Math.sqrt(v / W); });
  const cols = keys.filter((c) => sd[c] > 1e-9);
  const yM = train.reduce((a, t) => a + t.w * t.y, 0) / W;
  const p = cols.length; const A = Array.from({ length: p }, () => new Array(p).fill(0)); const b = new Array(p).fill(0);
  const z = (f) => cols.map((c) => (val(f, c) - mu[c]) / sd[c]);
  train.forEach((t) => { const x = z(t.f); const ry = t.y - yM; for (let i = 0; i < p; i++) { b[i] += t.w * x[i] * ry; for (let j = i; j < p; j++) A[i][j] += t.w * x[i] * x[j]; } });
  for (let i = 0; i < p; i++) { for (let j = 0; j < i; j++) A[i][j] = A[j][i]; A[i][i] += alpha; }
  const beta = linSolve(A, b);
  const pred = new Map();
  test.forEach((t) => { const x = z(t.f); let v = yM; for (let i = 0; i < p; i++) v += beta[i] * x[i]; pred.set(t.k, Math.max(0.02, Math.min(0.98, v))); });
  const coef = cols.map((c, i) => ({ c, b: beta[i] })).sort((a, b) => Math.abs(b.b) - Math.abs(a.b));
  return { pred, days: dates.length, rows: train.length, coef };
}
export function buildLinearOutlook1({ ovr, target, eventsOn, isStrong, isTargetOn, resolve }) {
  const R = resolve || ((x) => x);
  const strongOf = isStrong || ((d) => eventsOn(d).some((e) => /8のつく日|2のつく日/.test(e)));
  const dates = Object.keys(ovr || {}).filter((d) => d < target).sort();
  if (dates.length < LIN_MIN_DATES) return null;
  const allD = [...dates, target];
  // 店全体の直近3日（その日より前）
  const dayAvg = dates.map((d) => ovrDayAvg(ovr[d]));
  const store3Of = {};
  allD.forEach((d, i) => { const w = dayAvg.slice(Math.max(0, i - 3), i).filter((v) => v !== null); store3Of[d] = w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; });
  // 機種ごとの日別
  const series = new Map();
  dates.forEach((d) => (ovr[d].modelRows || []).forEach((r) => {
    if (r.isVariety || !r.total || r.total < LIN_MIN_N || r.wins === null || r.wins === undefined) return;
    const k = R(r.name); if (!series.has(k)) series.set(k, []);
    series.get(k).push({ d, wr: r.wins / r.total, n: r.total, sada: r.avgSada ?? 0, g: r.avgGsu > 0 ? r.avgGsu : null });
  }));
  const evNames = new Set(); dates.forEach((d) => eventsOn(d).forEach((e) => evNames.add(e)));
  const EV = [...evNames];
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const isMT = (d) => { const w = weekdayOf(d); return w === 1 || w === 2; };
  const rowFeat = (k, rows, i, d, nNow) => { // rows[0..i-1] が過去、d がその日
    const past = rows.slice(0, i); const wrs = past.map((x) => x.wr);
    const wr_all = mean(wrs); const base = wr_all ?? 0.4;
    const win = (m, mp) => (wrs.length >= mp ? mean(wrs.slice(-m)) : null);
    const wr_30 = win(30, 5), wr_7 = win(7, 3), wr_3 = win(3, 1);
    const gs = past.map((x) => x.g).filter((v) => v !== null); const g_all = mean(gs);
    const prev = past[past.length - 1];
    let since = null; for (let j = past.length - 1; j >= 0; j--) if (past[j].wr >= LIN_HERO) { since = past.length - j; break; }
    const ctx = (match) => { let s = 0, n = 0; past.forEach((x) => { if (match(x.d)) { s += x.wr; n += 1; } }); return (s + LIN_SHRINK * base) / (n + LIN_SHRINK); };
    const dd = parseInt(d.slice(8, 10), 10) % 10, wd = weekdayOf(d), st = strongOf(d);
    const ev1 = eventsOn(d)[0] || "";
    let mt_rel = null;
    if (!isMT(d) && g_all) { const ws = weekStartOf2(d); const mt = past.filter((x) => x.d >= ws && isMT(x.d) && x.g !== null).map((x) => x.g); if (mt.length) mt_rel = mean(mt) / g_all; }
    const f = {
      n: nNow, hist_n: past.length, wr_all, wr_30, wr_7, wr_3, wr_1: prev ? prev.wr : null,
      sada_3: past.length ? mean(past.slice(-3).map((x) => x.sada)) : null,
      g_rel1: prev && prev.g !== null && g_all ? prev.g / g_all : null,
      mom30: wr_30 !== null && wr_all !== null ? wr_30 - wr_all : null,
      mom3: wr_3 !== null && wr_all !== null ? wr_3 - wr_all : null,
      since_hero: since,
      wr_dow: ctx((x) => weekdayOf(x) === wd), wr_dd: ctx((x) => parseInt(x.slice(8, 10), 10) % 10 === dd),
      wr_strong: ctx((x) => strongOf(x) === st), wr_ev: ctx((x) => (eventsOn(x)[0] || "") === ev1),
      store3: store3Of[d], mt_rel, strong: st ? 1 : 0, ev_target: isTargetOn && isTargetOn(d, k) ? 1 : 0,
    };
    const evs = new Set(eventsOn(d)); EV.forEach((e) => { f[`ev_${e}`] = evs.has(e) ? 1 : 0; });
    return f;
  };
  const train = [], test = [];
  series.forEach((rows, k) => {
    rows.forEach((x, i) => { if (i >= 1) train.push({ k, d: x.d, y: x.wr, w: x.n, f: rowFeat(k, rows, i, x.d, x.n) }); });
    const last = rows[rows.length - 1];
    if (last && last.d === dates[dates.length - 1] && rows.length >= 2) test.push({ k, f: rowFeat(k, rows, rows.length, target, last.n) });
  });
  if (train.length < 200 || !test.length) return null;
  const keys = Object.keys(train[0].f);
  // 欠けは中央値で埋め、標準化（重み＝台数）
  const med = {}, mu = {}, sd = {};
  keys.forEach((c) => { const v = train.map((t) => t.f[c]).filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b); med[c] = v.length ? v[Math.floor(v.length / 2)] : 0; });
  const val = (f, c) => { const x = f[c]; return x === null || x === undefined || !Number.isFinite(x) ? med[c] : x; };
  const W = train.reduce((a, t) => a + t.w, 0);
  keys.forEach((c) => { let m = 0; train.forEach((t) => { m += t.w * val(t.f, c); }); m /= W; let v = 0; train.forEach((t) => { v += t.w * (val(t.f, c) - m) ** 2; }); mu[c] = m; sd[c] = Math.sqrt(v / W); });
  const cols = keys.filter((c) => sd[c] > 1e-9);
  const yM = train.reduce((a, t) => a + t.w * t.y, 0) / W;
  const p = cols.length; const A = Array.from({ length: p }, () => new Array(p).fill(0)); const b = new Array(p).fill(0);
  const z = (f) => cols.map((c) => (val(f, c) - mu[c]) / sd[c]);
  // sklearn の Ridge（sample_weight あり）と同じ：重み付きで中心化し、罰則は alpha×|β|²
  train.forEach((t) => { const x = z(t.f); const ry = t.y - yM; for (let i = 0; i < p; i++) { b[i] += t.w * x[i] * ry; for (let j = i; j < p; j++) A[i][j] += t.w * x[i] * x[j]; } });
  for (let i = 0; i < p; i++) { for (let j = 0; j < i; j++) A[i][j] = A[j][i]; A[i][i] += LIN_ALPHA; }
  const beta = linSolve(A, b);
  const pred = new Map();
  test.forEach((t) => { const x = z(t.f); let v = yM; for (let i = 0; i < p; i++) v += beta[i] * x[i]; pred.set(t.k, Math.max(0.02, Math.min(0.98, v))); });
  const coef = cols.map((c, i) => ({ c, b: beta[i] })).sort((a, b) => Math.abs(b.b) - Math.abs(a.b));
  return { pred, days: dates.length, rows: train.length, coef };
}

// 見通しの本体。target＝見たい日（その日より前の民レポだけを使う）
// v0.4.16：新台開放の台番検出（指示書 2026-12-08）。
//   新台入れ替えの日（R）より前の「そろった日」直近3日の台番から、R〜予想日の前日の「そろった日」に一度も出てこない台番を新台とする。
//   過去の検証：6/9・7/7・8/4は消えた台番と開放日の新台が全数一致、9/8は30台一致（開放日に961・966が追加）。
//   新台は開放した日だけ強い（5回とも勝率65〜76%、平均+1300〜+4800枚。ほかの台は36〜53%）。2日目以降は普通に扱う。
export const NEW_MACHINE_RATE = 0.70;      // 開放日の新台の予想勝率（過去5回の初日の平均がおよそ70%）
export const NEW_MACHINE_COMPLETE = 0.85;  // 行数が直近14日の中央値×0.85以上の日だけ「そろった日」
export function slotRangesText(nos) {
  const a = [...new Set(nos)].sort((x, y) => x - y); const groups = [];
  a.forEach((n) => { const g = groups[groups.length - 1]; if (g && n === g[1] + 1) g[1] = n; else groups.push([n, n]); });
  const multi = groups.filter((g) => g[1] > g[0]), single = groups.filter((g) => g[1] === g[0]);
  return [...multi.map((g) => `${g[0]}〜${g[1]}`), ...single.map((g) => `${g[0]}`)].join("・");
}
export function completeDays(days) { // days: 日付順 [{date, rows}]
  const out = new Set();
  days.forEach((d, i) => {
    const prev = days.slice(Math.max(0, i - 14), i).map((x) => x.rows.length).sort((a, b) => a - b);
    const med = prev.length ? prev[Math.floor((prev.length - 1) / 2)] : 0;
    if (!prev.length || d.rows.length >= med * NEW_MACHINE_COMPLETE) out.add(d.date);
  });
  return out;
}
export function findNewMachineSlots({ days, target, eventsOn }) {
  const empty = { replaceDate: null, slots: [], ranges: "", prevModels: {}, openDate: null, status: "none" };
  const has = (d, w) => eventsOn(d).some((e) => e.includes(w));
  const evDates = [...new Set([...days.map((d) => d.date), target])].sort();
  const R = [...days.map((d) => d.date)].filter((d) => d <= target && has(d, "新台入れ替え")).pop();
  if (!R) return empty;
  // R〜予想日の前日に「新台開放」があれば、その開放はもう終わっている
  if (days.some((d) => d.date >= R && d.date < target && has(d.date, "新台開放"))) return { ...empty, replaceDate: R, status: "done" };
  const full = completeDays(days);
  const okDays = days.filter((d) => full.has(d.date));
  const before = okDays.filter((d) => d.date < R).slice(-3);
  const after = okDays.filter((d) => d.date >= R && d.date < target);
  if (!before.length || !after.length) return { ...empty, replaceDate: R, status: "unknown" };
  const seenAfter = new Set(after.flatMap((d) => d.rows.map((r) => r.no)));
  const prevModels = {};
  before.forEach((d) => d.rows.forEach((r) => { if (!seenAfter.has(r.no)) prevModels[r.no] = r.em || r.model || ""; }));
  const slots = Object.keys(prevModels).map(Number).sort((a, b) => a - b);
  const openDate = has(target, "新台開放") ? target : (evDates.find((d) => d > target && has(d, "新台開放")) || null);
  return { replaceDate: R, slots, ranges: slotRangesText(slots), prevModels, openDate, status: slots.length ? (openDate === target ? "open" : "waiting") : "none", before: before.map((d) => d.date), after: after.map((d) => d.date) };
}

// v0.4.21：見通しのイベント欄の1行メモ（普通の日だけ。ランクとは別。12/15エクスポートの普通の日の店全体の勝率で確認）
//   店全体が2日続けてマイナスの翌日 40.6%（30日、ほか37.8%）／強い日に+150枚以上出した翌日 36.3%（24日、ほか38.6%）
//   月初1〜5日 41.0%（27日）／月末26日〜 36.4%（29日）／土日 40.6%（54日、平日37.3%）／弱いイベントだけの重なり 33.0%（3日）
export const WEAK_EVENTS = ["めじるしチャーム", "アクスタ", "狂炎", "ファン感"];
export const JUG_EVENTS = ["3*3", "玉ピーカード", "アクキー", "勇者たまピー", "玉屋魂DMM"];
export const CROWD_EVENTS = ["8のつく日", "2のつく日", "新台開放", "アクキー", "勇者たまピー", "3*3", "玉屋魂DMM", "創業日"]; // v0.4.23：抽選が多い日
export const DEAD_LOW_EVENTS = ["狂炎", "アクスタ", "めじるしチャーム"];
export const JUG_WEAK_EVENTS = ["DMM*玉屋", "玉ピーカード", "FS🌈"];
export const TRAP_EVENTS = ["狂炎", "アクスタ", "めじるし", "極誓"]; // v0.4.25
export function outlookNotes({ ovr, target, eventsOn, isStrong }) {
  const st = isStrong || ((d) => eventsOn(d).some((e) => /8のつく日|2のつく日/.test(e)));
  const notes = [];
  const evs = eventsOn(target);
  const crowd = evs.some((e) => CROWD_EVENTS.includes(e));
  const allPrev = Object.keys(ovr || {}).filter((d) => d < target).sort();
  const catAvg = (d, c) => { let t = 0, n = 0; ((ovr[d] || {}).modelRows || []).forEach((r) => { if (!r.isVariety && r.total && r.avgSada !== null && r.avgSada !== undefined && modelCategoryOf(r.name) === c) { t += r.avgSada * r.total; n += r.total; } }); return n ? t / n : null; };
  // v0.4.23：抽選が多い日（強いイベント）で、昨日ジャグラーがATより大きく出ていた（12/17エクスポート：30日でジャグラー 47.8%、ほかの抽選の多い日 56.2%）
  if (crowd) {
    const pd = allPrev[allPrev.length - 1];
    const j = pd ? catAvg(pd, "jug") : null, a = pd ? catAvg(pd, "at") : null;
    if (j !== null && a !== null && j - a >= 150) notes.push({ c: "#e5697a", t: `⚠️ 昨日はジャグラーが大きく出た（ジャグラー${j >= 0 ? "+" : ""}${Math.round(j)}枚・AT${a >= 0 ? "+" : ""}${Math.round(a)}枚）→ 今日は強い日でもジャグラー控えめ（過去30日：47.8%、ほかの強い日 56.2%）` });
  }
  // v0.4.24：新台開放から3日目（12/21エクスポート：過去6回、3日目の新台 149台日で勝率34%・平均−670枚。開放日は69%）
  { const opens = allPrev.filter((d) => eventsOn(d).includes("新台開放")); const o = opens[opens.length - 1];
    if (o && allPrev.filter((d) => d > o).length === 1) notes.push({ c: "#e5697a", t: `⚠️ 新台開放（${md(o)}）から3日目：過去6回、3日目の新台は勝率34%・平均−670枚と回収されやすい（開放日は69%）` }); }
  // v0.4.25：新台開放から4日目（12/21エクスポート：過去6回、4日目の新台 149台日で勝率約54%・+820枚。3日目の回収の次に戻す）
  { const opens = allPrev.filter((d) => eventsOn(d).includes("新台開放")); const o = opens[opens.length - 1];
    if (o && allPrev.filter((d) => d > o).length === 2) notes.push({ c: "#9ece6a", t: `📈 新台開放（${md(o)}）から4日目：過去6回、4日目の新台は勝率約54%（3日目34%から戻す）` }); }
  // v0.4.26：イベント×機種（12/21エクスポート、✓登録の週を除く。機種のいつもの勝率との差）
  if (evs.includes("3*3")) notes.push({ c: "#9ece6a", t: "🎰 3*3はマイジャグラー（過去22回 61.6%、いつもより+14pt）。ミスター（−11pt）・ネオアイム（−9pt）は控えめ" });
  if (!evs.length && !st(target) && parseInt(target.slice(8, 10), 10) % 10 !== 5) notes.push({ c: "#e5697a", t: "🔴 イベントなしの日：✓以外のジャグラーは厳しい（過去 ジャグラー30.3%・いつもより−11pt、マイジャグ28.7%、ミリオンゴッド28.4%）" });
  if (st(target)) return notes;
  const avgNV = (d) => { let t = 0, n = 0; ((ovr[d] || {}).modelRows || []).forEach((r) => { if (!r.isVariety && r.total && r.avgSada !== null && r.avgSada !== undefined) { t += r.avgSada * r.total; n += r.total; } }); return n ? t / n : null; };
  const prev = Object.keys(ovr || {}).filter((d) => d < target).sort().slice(-2);
  if (evs.length >= 2 && evs.every((e) => WEAK_EVENTS.includes(e))) notes.push({ c: "#e5697a", t: "⚠️ 弱いイベント同士の重なり（過去3回：めじるし+狂炎 29.4%・アクスタ+狂炎 34.6%・めじるし+ファン感 35.1%）" });
  if (prev.length === 2 && avgNV(prev[0]) < 0 && avgNV(prev[1]) < 0) notes.push({ c: "#9ece6a", t: "📈 店全体が2日続けてマイナスの翌日（過去30日：普通の日 40.6%、ほか37.8%）" });
  const p1 = prev[prev.length - 1];
  if (p1 && st(p1) && (avgNV(p1) ?? 0) >= 150) notes.push({ c: "#e5697a", t: `📉 強い日（${md(p1)}）に店全体で+${Math.round(avgNV(p1))}枚出した翌日（過去24日：36.3%、ほか38.6%）` });
  // v0.4.22：前日がAT寄りで、今日がジャグラーの強いイベント（12/17エクスポート：12日・ジャグラー 56.1%、ほかの同じイベントの日 45.9%）
  if (p1 && !st(p1) && evs.some((e) => JUG_EVENTS.includes(e))) {
    const cw = (d, c) => { let w = 0, n = 0; ((ovr[d] || {}).modelRows || []).forEach((r) => { if (!r.isVariety && r.total && r.wins !== null && r.wins !== undefined && modelCategoryOf(r.name) === c) { w += r.wins; n += r.total; } }); return n ? w / n : null; };
    const j = cw(p1, "jug"), a = cw(p1, "at");
    if (j !== null && a !== null && j - a <= -0.05) notes.push({ c: "#9ece6a", t: `🎰 昨日はAT寄り（ジャグラー${Math.round(j * 100)}%・AT${Math.round(a * 100)}%）→ 今日はジャグラーの強いイベント（過去12日：ジャグラー 56.1%、ほかの同じイベントの日 45.9%。参考）` });
  }
  // v0.4.23：抽選が少ない日の「狙える／回収気味」（12/17エクスポート：狙える44日 店全体40.6%・+54枚、見通し1位 47.5%・+142枚／回収気味85日 35.1%・−152枚、見通し1位 41.7%・−185枚。3期間とも同じ向き）
  if (!crowd && p1) {
    const go = [];
    if (dayGap(p1, target) >= 2 || evs.includes("新台入れ替え")) go.push("店休日明け/新台入れ替え");
    const pAvg = avgNV(p1);
    if (st(p1) && pAvg !== null && pAvg < 150) go.push("強い日が控えめだった翌日");
    if (parseInt(target.slice(8, 10), 10) <= 5) go.push("月初1〜5日");
    let neg = 0; for (let i = allPrev.length - 1; i >= 0; i--) { const v = avgNV(allPrev[i]); if (v !== null && v < 0) neg += 1; else break; }
    if (neg >= 2) go.push(`店${neg}連敗明け`);
    if (weekdayOf(target) === 6) go.push("土曜");
    const afterBig = st(p1) && pAvg !== null && pAvg >= 150;
    const deadOnly = evs.length > 0 && evs.every((e) => DEAD_LOW_EVENTS.includes(e));
    // v0.4.25：🔴は「回収の目印」がある日だけ（グラビ12/22、12/21エクスポートで確認。抽選が少ない日133日）
    //   目印：強い日に出しすぎた翌日／狂炎・アクスタ・めじるし・極誓／0・6・9のつく日／水木（5のつく日を除く）
    //   🟢狙える条件あり＆目印なし 28日 42.6%・+124枚（前41.3/中47.1/新43.3）／🔴目印あり＆狙える条件なし 67日 34.6%・−178枚／⚪それ以外 38日 37.3%・−56枚
    const dn = parseInt(target.slice(8, 10), 10), wdT = weekdayOf(target);
    const red = [];
    if (afterBig) red.push("強い日に出しすぎた翌日");
    const trap = evs.filter((e) => TRAP_EVENTS.some((t) => e.includes(t)));
    if (trap.length) red.push(trap.join("・"));
    if ([0, 6, 9].includes(dn % 10)) red.push(`${dn % 10}のつく日`);
    if ((wdT === 3 || wdT === 4) && dn % 10 !== 5) red.push(wdT === 3 ? "水曜" : "木曜");
    const goOk = go.length && !afterBig && !deadOnly;
    if (goOk && !red.length) notes.unshift({ c: "#9ece6a", t: `🟢 狙える低抽選日（${go.join("・")}）：過去28日 店全体42.6%・+124枚` });
    else if (red.length && !goOk) notes.unshift({ c: "#e5697a", t: `🔴 回収気味の低抽選日（${red.join("・")}）：過去67日 店全体34.6%・−178枚。✓週オススメ以外は控えめに` });
    else notes.unshift({ c: "#8b93a3", t: `⚪ ふつうの低抽選日（${[...go, ...red].join("・") || "目立つ条件なし"}）：過去38日 店全体37.3%・−56枚` });
    const jw = evs.filter((e) => JUG_WEAK_EVENTS.includes(e));
    if (jw.length) notes.push({ c: "#9ece6a", t: `🎰 ジャグラーを狙う弱いイベント（${jw.join("・")}）：過去20日 ジャグラー47.0%、ほかの低抽選日34.3%（10/27以降は38.4%と弱め）` });
  }
  // v0.4.25：普通の日（8・2のつく日以外）のイベント・日付のメモ（12/21エクスポート、普通の日178日 平均38.3%）
  { const e = evs.join("、"), dn2 = parseInt(target.slice(8, 10), 10), w2 = weekdayOf(target);
    if (/玉屋魂DMM|桜梅桃李|勇者たまピー/.test(e)) notes.push({ c: "#9ece6a", t: "🟢 隠れ強イベント（玉屋魂DMM・桜梅桃李・勇者たまピー）：過去16日 店全体45.8%・+221枚（ジャグラー54.0%）" });
    if (dn2 % 10 === 5 && (w2 === 0 || w2 === 6)) notes.push({ c: "#9ece6a", t: "🟢 5のつく日×土日：過去7日 店全体45.7%、ジャグラー60.8%（日数は少なめ）" });
    if (/アクキー|玉ピーカード/.test(e)) notes.push({ c: "#e8b34c", t: "🤡 ジャグラー向けイベント（アクキー・玉ピーカード）：過去16日 ジャグラー51.3%、AT36.5%。AT機は注意" });
  }
  const day = parseInt(target.slice(8, 10), 10), wd = weekdayOf(target);
  if (day <= 5) notes.push({ c: "#9ece6a", t: "📅 月初1〜5日（過去27日：普通の日 41.0%、ほか37.8%）" });
  if (day >= 26) notes.push({ c: "#e5697a", t: "📅 月末26日〜（過去29日：普通の日 36.4%、ほか38.7%）" });
  if (wd === 0 || wd === 6) notes.push({ c: "#9ece6a", t: "📅 土日（過去54日：普通の日 40.6%、平日37.3%）" });
  return notes;
}
export function buildOutlook({ ovr, target, eventsOn, isTargetOn, resolve, weekPlay, weekRecMap, isStrong }) {
  const dates = Object.keys(ovr || {}).filter((d) => d < target).sort();
  if (dates.length < 10) return null;
  const R = resolve || ((x) => x);
  const tEvents = eventsOn(target);
  const tDig = parseInt(target.slice(8, 10), 10) % 10;
  const tWd = weekdayOf(target);
  // 機種ごとの日別データ
  const series = new Map(); // key -> Map(date -> {wins,total,avg})
  const names = {};
  dates.forEach((d) => ovr[d].modelRows.forEach((r) => {
    if (r.isVariety || !r.total || r.wins === null || r.wins === undefined) return;
    const k = R(r.name);
    names[k] = r.name;
    if (!series.has(k)) series.set(k, new Map());
    series.get(k).set(d, { wins: r.wins, total: r.total, avg: r.avgSada });
  }));
  // 条件（予想日に当てはまるもの）。日付末尾は、同じ日がほぼイベントで登録済みなら二重に数えない
  const conds = [];
  tEvents.forEach((E) => conds.push({ id: `ev:${E}`, label: `「${E}」`, match: (d) => eventsOn(d).includes(E) }));
  if (!tEvents.length) conds.push({ id: "noev", label: "イベント無し", match: (d) => !eventsOn(d).length });
  const digMatch = (d) => parseInt(d.slice(8, 10), 10) % 10 === tDig;
  const digDays = dates.filter(digMatch);
  const dupDig = conds.some((c) => c.id.startsWith("ev:") && digDays.length && digDays.filter(c.match).length / digDays.length >= 0.8);
  if (!dupDig) conds.push({ id: "dig", label: `${tDig}のつく日`, match: digMatch });
  conds.push({ id: "wd", label: `${WD[tWd]}曜日`, match: (d) => weekdayOf(d) === tWd });
  const condDays = conds.map((c) => new Set(dates.filter(c.match)));
  // 主役の履歴（予想日のイベントごと）
  const shuyakuHistory = tEvents.map((E) => ({
    event: E,
    days: dates.filter((d) => eventsOn(d).includes(E)).map((d) => ({ date: d, list: shuyakuOf(ovr[d], R) })).reverse(),
    zen: zenFavorites({ ovr, dates, event: E, eventsOn, resolve: R }),
    jug: jugglerCharacter({ ovr, dates, event: E, eventsOn, isStrong }),
  }));
  // v0.4.18：ゾロ目の日（勇者たまピーの日）。過去の勇者たまピーの日の機種の上がり方
  const zorome = isZoromeDay(target) || tEvents.some((e) => e.includes("勇者たまピー"));
  const shuyakuCount = {};
  const seenShu = new Set(); // 同じ日に2つのイベント（例：メガンダイ＋8のつく日）があっても1回と数える
  shuyakuHistory.forEach((h) => h.days.forEach((x) => x.list.forEach((s) => { const id = `${x.date}|${s.key}`; if (seenShu.has(id)) return; seenShu.add(id); shuyakuCount[s.key] = (shuyakuCount[s.key] || 0) + 1; })));
  // v0.4.5：店のオススメ機種（登録）。過去の登録週の成績（その機種のいつもとの差）を測る。少ないうちは+5%（10/28の分析値）
  const recKeysOf = (d) => new Set(((weekRecMap || {})[weekStartOf2(d)] || []).map(R));
  let recW = 0, recT = 0, recBase = 0, recDays = 0;
  const baseOf = {};
  series.forEach((m, k) => { let w = 0, t = 0; m.forEach((x) => { w += x.wins; t += x.total; }); baseOf[k] = t ? w / t : null; });
  dates.forEach((d) => { const ks = recKeysOf(d); if (!ks.size) return; ks.forEach((k) => { const x = series.get(k) && series.get(k).get(d); if (x && baseOf[k] !== null) { recW += x.wins; recT += x.total; recBase += baseOf[k] * x.total; recDays += 1; } }); });
  const recMeasured = recT ? (recW - recBase) / recT : null;
  const recLift = recMeasured === null ? 0.05 : (recMeasured * recDays + 0.05 * 20) / (recDays + 20);
  const targetRec = recKeysOf(target);
  const weekDaysSoFar = dates.filter((d) => d >= weekStartOf2(target) && d < target).length;
  // 機種ごとの見通し
  const lastDate = dates[dates.length - 1];
  const models = [];
  series.forEach((m, k) => {
    const latest = m.get(lastDate);
    if (!latest || latest.total < 3) return; // 今も置いてあり3台以上の機種
    let W = 0, T = 0;
    m.forEach((x) => { W += x.wins; T += x.total; });
    if (m.size < 15 || !T) return;
    const base = W / T;
    const parts = [];
    let est = base;
    conds.forEach((c, ci) => {
      let w = 0, t = 0, nd = 0;
      condDays[ci].forEach((d) => { const x = m.get(d); if (x) { w += x.wins; t += x.total; nd += 1; } });
      if (nd < 3 || !t) return;
      const rate = w / t;
      const weight = nd / (nd + 8); // 日数が少ないほど控えめに
      est += weight * (rate - base);
      parts.push({ label: c.label, rate, days: nd, diff: rate - base });
    });
    // v0.4.1：機種の勢い（直近30日・直近3日の勝率がいつもより高い/低い）。10/25の検証で係数0.4・0.2が最も当たった
    const dsAll = [...m.keys()].sort();
    const recentRate = (k) => { const ks = dsAll.slice(-k); let w = 0, t = 0; ks.forEach((d) => { const x = m.get(d); w += x.wins; t += x.total; }); return ks.length >= Math.min(k, 3) && t ? w / t : null; };
    const r30 = dsAll.length >= 20 ? recentRate(30) : null, r3 = recentRate(3);
    if (r30 !== null) { est += 0.4 * (r30 - base); parts.push({ label: "直近30日の勢い", rate: r30, days: Math.min(30, dsAll.length), diff: r30 - base }); }
    if (r3 !== null) { est += 0.2 * (r3 - base); parts.push({ label: "直近3日", rate: r3, days: Math.min(3, dsAll.length), diff: r3 - base }); }
    // v0.4.4：今週（月曜から前日まで）いつもより回されているか。10/28の検証で、上位20%の機種は残りの日の勝率がいつもより+3.5%（下位20%は-2.4%）
    let week = null;
    const isRec = targetRec.has(k);
    if (isRec) est += recLift;
    if (weekPlay) {
      const lv = weekPlay.level(k, target); const pv = weekPlay.priorOf(k, target);
      if (lv === "hot") est += 0.035; else if (lv === "cold") est -= 0.024;
      if (pv !== null) week = { level: lv, pct: Math.exp(pv) - 1, days: weekDaysSoFar };
    }
    // イベント対象機種（3*3など）：過去に対象だった日の成績
    const isTarget = isTargetOn ? isTargetOn(target, k) : false;
    let targetPart = null;
    if (isTarget) {
      let w = 0, t = 0, nd = 0;
      m.forEach((x, d) => { if (isTargetOn(d, k)) { w += x.wins; t += x.total; nd += 1; } });
      if (nd >= 2 && t) { targetPart = { rate: w / t, days: nd, diff: w / t - base }; est += (nd / (nd + 8)) * (w / t - base); }
    }
    // 直近30日の金合わせ（その機種で効いている時だけ表示）
    const ds = [...m.keys()].sort();
    const avgs = ds.map((d) => m.get(d).avg);
    const l30 = ds.map((_, i) => { const w = avgs.slice(Math.max(0, i - 30), i).filter((v) => v !== null); return w.length >= 20 ? w.reduce((a, b) => a + b, 0) / w.length : null; });
    const expOf = (d) => { // その日のイベントから見た「いつもの」平均（同じイベントの日の平均、無ければイベント無しの日の平均）
      const ev = eventsOn(d);
      const same = ds.filter((x) => x !== d && (ev.length ? eventsOn(x).some((e) => ev.includes(e)) : !eventsOn(x).length)).map((x) => m.get(x).avg).filter((v) => v !== null);
      return same.length >= 3 ? same.reduce((a, b) => a + b, 0) / same.length : null;
    };
    const xs = [], ys = [];
    ds.forEach((d, i) => { const e = l30[i] !== null && avgs[i] !== null ? expOf(d) : null; if (e !== null) { xs.push(l30[i]); ys.push(avgs[i] - e); } });
    let balance = null;
    if (xs.length >= 60) {
      const r = pearsonCorrelation(xs, ys);
      const all = avgs.slice(-30).filter((v) => v !== null);
      const cur = all.length >= 20 ? all.reduce((a, b) => a + b, 0) / all.length : null;
      if (r !== null && r <= -0.25 && cur !== null) {
        const sorted = [...xs].sort((a, b) => a - b);
        const pos = cur <= quantile(sorted, 1 / 3) ? "lo" : cur >= quantile(sorted, 2 / 3) ? "hi" : "mid";
        balance = { r, cur, pos, n: xs.length };
      }
    }
    // v0.4.22：前日（普通の日）の「1台爆裂型」＝勝率はいつも通りなのに平均差枚だけ高い（数台の大勝ちで平均が上がった）
    //   12/17エクスポートで確認：翌日の勝率は機種のいつもより −1.9pt（95%範囲 −3.5〜−0.4、914機種日）。「薄勝ちベース型」（逆）は +1.2pt で偶然の範囲なので出さない
    let burst = false;
    if (!(isStrong ? isStrong(lastDate) : false)) {
      const prevs = [...m.entries()].filter(([d, x]) => d < lastDate && x.total >= 3).map(([, x]) => x);
      if (prevs.length >= 5 && latest.avg !== null && latest.avg !== undefined) {
        const ws = prevs.map((x) => x.wins / x.total), ss = prevs.map((x) => x.avg ?? 0);
        const mu = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => { const u = mu(a); return Math.sqrt(a.reduce((x, y) => x + (y - u) ** 2, 0) / (a.length - 1)); };
        const zw = sd(ws) > 0 ? (latest.wins / latest.total - mu(ws)) / sd(ws) : null, zs = sd(ss) > 0 ? (latest.avg - mu(ss)) / sd(ss) : null;
        if (zw !== null && zs !== null && zw - zs < -0.8) burst = true;
      }
    }
    models.push({ key: k, name: names[k], total: latest.total, base, est: Math.max(0.02, Math.min(0.98, est)), parts, isTarget, targetPart, shuyaku: shuyakuCount[k] || 0, balance, week, isRec, burst });
  });
  // v0.4.10：学習モデル（線形版）があれば見通しをそれに置き換える。⭐店のオススメ（登録）はモデルに入っていないので上乗せ
  let linear = null;
  try { linear = buildLinearOutlook({ ovr, target, eventsOn, isStrong, isTargetOn, resolve }); } catch (e) { linear = null; }
  const strongTarget = (isStrong || ((d) => eventsOn(d).some((e) => /8のつく日|2のつく日/.test(e))))(target);
  models.forEach((m) => {
    m.estOld = m.est;
    if (linear && linear.pred.has(m.key)) { m.est = Math.max(0.02, Math.min(0.98, linear.pred.get(m.key) + (m.isRec ? recLift : 0))); m.lin = true; }
    const sh = STRONG_HIT_MODELS.find((x) => x.match.test(m.name || m.key));
    m.strongHit = strongTarget && sh ? sh : null;
  });
  models.sort((a, b) => b.est - a.est);
  // 店の直近3日
  const sl = buildStoreLevel(Object.fromEntries(dates.map((d) => [d, ovr[d]])));
  const l3dates = Object.keys(sl.l3).sort();
  const nextOf = {}; dates.forEach((d, i) => { if (i + 1 < dates.length) nextOf[d] = dates[i + 1]; });
  const grp = { hi: [], lo: [], mid: [] };
  l3dates.forEach((d) => { const lv = sl.level[d]; const nx = nextOf[d]; if (lv && nx) { const a = ovrDayAvg(ovr[nx]); if (a !== null) grp[lv].push(a); } });
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const store = { level: sl.level[lastDate] || null, l3: sl.l3[lastDate] ?? null, nextHi: mean(grp.hi), nextLo: mean(grp.lo), nextMid: mean(grp.mid), nHi: grp.hi.length, nLo: grp.lo.length };
  // 新台の導入日（民レポで初めて出た日。最初の日は除く）
  const firstSeen = {};
  dates.forEach((d) => ovr[d].modelRows.forEach((r) => { if (!r.isVariety && r.total >= 3) { const k = R(r.name); if (!firstSeen[k]) firstSeen[k] = { d, r }; } }));
  let nw = 0, nt = 0, ns = 0, nn = 0, nDay2w = 0, nDay2t = 0;
  Object.values(firstSeen).forEach(({ d, r }) => {
    if (d === dates[0]) return;
    nw += r.wins || 0; nt += r.total; ns += r.avgSada || 0; nn += 1;
    const i = dates.indexOf(d);
    if (i + 1 < dates.length) { const r2 = ovr[dates[i + 1]].modelRows.find((x) => R(x.name) === R(r.name)); if (r2 && r2.total) { nDay2w += r2.wins || 0; nDay2t += r2.total; } }
  });
  const newMachine = nn >= 3 ? { models: nn, rate: nt ? nw / nt : null, avg: ns / nn, nextRate: nDay2t ? nDay2w / nDay2t : null } : null;
  const notes = outlookNotes({ ovr, target, eventsOn, isStrong });
  let ss = null; try { const x = ssConditionsFor({ ovr, target, eventsOn, resolve: R }); ss = { zen1: x.zen1, zen1Name: x.zen1 ? (models.find((m) => m.key === x.zen1) || {}).name || x.zen1 : null, akk: x.akk }; } catch (e) { ss = null; }
  return { notes, ss, zorome, linear: linear ? { days: linear.days, rows: linear.rows, coef: linear.coef.slice(0, 6) } : null, strongTarget, rec: { lift: recLift, measured: recMeasured, days: recDays, registered: targetRec.size }, target, lastDate, events: tEvents, conds: conds.map((c, i) => ({ label: c.label, days: condDays[i].size })), models, shuyakuHistory, store, newMachine };
}

const EVENT_DELIMITER = "、";
export function splitNames(s) {
  return String(s || "").split(EVENT_DELIMITER).map((x) => x.trim()).filter(Boolean);
}
function joinNames(list) {
  return list.filter(Boolean).join(EVENT_DELIMITER);
}
const KV_DEFAULTS = {
  [KEYS.pages]: [], [KEYS.eventNames]: [], [KEYS.strong]: [], [KEYS.semi]: [], [KEYS.closed]: [],
  [KEYS.dateEvent]: {}, [KEYS.undo]: [], [KEYS.aliases]: {}, [KEYS.noModel]: {}, [KEYS.gtype]: {},
  [KEYS.eventTargets]: {}, [KEYS.dateEventTargets]: {}, [KEYS.noData]: [], [KEYS.weekRec]: {},
};
const NO_EVENT_LABEL = "イベント無し";
const DIGIT2_COLOR = "#7dcfff";
const DIGIT7_COLOR = "#f6a04d";
const RANGE_OPTIONS = [
  { key: 10, label: "10日足" }, { key: 20, label: "20日足" }, { key: 30, label: "30日足" },
  { key: 60, label: "60日足" }, { key: "all", label: "全期間" },
];
const SYMBOL_COLORS = { "☆": "#e5484d", "〇": "#f2d24b", "▽": "#9ece6a", "□": "#7aa2f7", "×": "#5a6272", "－": "#2f3644" };
// v0.4.11：スプレッドシートの配置図にランクの色をつける Apps Script（共通設定の「🎨 スプレッドシートに色付け」からコピー）
export const SHEET_COLOR_SCRIPT = "/**\n * 配置図に「ランク × 自分の予想」を色分けする（Google Apps Script）\n *\n * 使い方\n *   1) メニュー「🎨 店名」→「① 予想タブを作る」… 配置図をコピーして「配置図（予想）」を作る（最初の1回だけ）\n *   2) 「配置図（予想）」で台番マスを手で塗る：予想S＝赤、予想A＝オレンジ、避けたい台＝青\n *   3) アプリの書き出しを「ランク」タブの A1 に貼る（毎回上書き）\n *   4) メニュー「② 色をつける（ランク＋予想）」\n *\n * 📱 スマホアプリでは（メニューが出ないので）\n *   ・「ランク」タブの I1 のチェックボックスをタップ → 色がつく（チェックは自動で外れます）\n *   ・「ランク」タブの A・B列に貼り付けた／書き換えたときも自動で色がつく\n *   ・結果は「ランク」タブの J1 に表示されます\n *   ※ チェックボックスはパソコンでスプレッドシートを開いたときに自動で置かれます\n *\n * 配置図の「数字だけのマス」（台番）の背景色だけを変えます。行・列・罫線・文字はそのまま。\n * 優先順位： 重なり（予想S/A かつ ランクSS/S/A） ＞ 予想だけ ＞ ランクだけ\n * 覚え方： 自分の予想＝赤（S）・オレンジ（A）・青（避けたい）\n *         ランク＝濃い緑（SS）・緑（S）・黄緑（A）・黄色（B）・薄い水色（C〜E）\n *         重なり（予想S/A × ランクS/A）＝ピンク・紫 / 予想S/A × ランクSS＝濃いマゼンタ・濃い紫\n *         避けたいのにランクSS/S/A＝茶色（要注意）\n *\n * 2026-12-17：アプリ v0.4.21 のランク「SS」（新台開放初日・8のつく日の全台系率1位・アクキー×マイジャグ）に対応\n * 2026-12-17：アプリ v0.4.22 の「狙い」列（E列：★本命／▽後回し）に対応。★本命＝台番を太字、▽後回し＝台番を灰色の字\n * 2026-12-21：v0.4.24 の「★★超本命」＝台番を太字＋下線\n * 2026-12-22：ランクC〜Eの色を灰→薄い水色に（自分の予想の「避けたい」は今まで通り濃い青で塗る）\n *            （罫線には触りません。「色を消す」で背景・太字・灰色の字が元に戻ります。配置図の台番マスの太字は毎回いったん普通に戻ります）\n */\n\n// ===== 店の設定（玉屋本店用・変更不要）=====\nconst STORE_NAME = '玉屋';\nconst MIN_NO = 100, MAX_NO = 9999;  // 台番とみなす数字の範囲\n\n// ===== タブ名 =====\nconst LAYOUT_SHEET = '';            // 配置図のタブ名。空なら「ランク」「配置図（予想）」以外で一番左のタブ\nconst RANK_SHEET = 'ランク';        // アプリの書き出しを貼るタブ\nconst PRED_SHEET = '配置図（予想）'; // 自分の予想を塗るタブ\n\n// 📱 スマホ用ボタンの場所（「ランク」タブ）\nconst BTN_LABEL_CELL = 'H1';        // 「📱色をつける→」の文字\nconst BTN_CELL = 'I1';              // チェックボックス\nconst STATUS_CELL = 'J1';           // 結果の表示\nconst BTN_LABEL = '📱色をつける→';\n\n// 予想タブで使う色（これ以外でも、赤っぽい色→S、オレンジっぽい色→A、青っぽい色→避け と自動で判定）\nconst PRED_PAINT = { S: '#ff6b6b', A: '#ffa94d', X: '#4dabf7' };\n\n// ===== 配置図（本体）の色（好みで変更可）=====\nconst COLORS = {\n  // ★ 重なり：予想 × ランク（左が予想、右がランク）\n  SS: '#f06595', // 予想S × ランクS … 濃いピンク（最強）\n  SA: '#fcc2d7', // 予想S × ランクA … 薄いピンク\n  AS: '#b197fc', // 予想A × ランクS … 紫\n  AA: '#e5dbff', // 予想A × ランクA … 薄い紫\n  XS: '#b5835a', // 避けたい × ランクS … 茶色（要注意）\n  XA: '#b5835a', // 避けたい × ランクA … 茶色（要注意）\n  // ★ 重なり：予想 × ランクSS（v0.4.21〜）\n  'S+SS': '#c2255c', // 予想S × ランクSS … 濃いマゼンタ（最強の上）\n  'A+SS': '#7950f2', // 予想A × ランクSS … 濃い紫\n  'X+SS': '#b5835a', // 避けたい × ランクSS … 茶色（要注意）\n  // 自分の予想だけ（ランクはB以下 or なし）\n  pS: '#ff6b6b', // 赤\n  pA: '#ffa94d', // オレンジ\n  pX: '#4dabf7', // 避けたい … 青\n  // ランクだけ（予想なし）\n  rSS: '#2f9e44', // 濃い緑（別格）\n  rS: '#51cf66', // 緑\n  rA: '#c0eb75', // 黄緑\n  rB: '#ffec99', // 黄色\n  rC: '#d0ebff', // 薄い水色（2026-12-22：灰→水色。自分の予想の「避けたい＝濃い青」と見分けられる薄さ）\n  rD: '#d0ebff', // 薄い水色\n  rE: '#d0ebff', // 薄い水色\n};\nconst RESET_COLOR = '#ffffff';      // どれにも当てはまらない台番マスの色（前回の色を消す）。消したくなければ null\n\n// ------------------------------------------------------------\n\nfunction onOpen() {\n  SpreadsheetApp.getUi().createMenu('🎨 ' + STORE_NAME)\n    .addItem('① 予想タブを作る（配置図をコピー）', 'makePredSheet')\n    .addItem('② 色をつける（ランク＋予想）', 'colorAll')\n    .addSeparator()\n    .addItem('凡例を見る', 'showLegend')\n    .addItem('色を消す（台番のマスだけ）', 'clearRankColors')\n    .addItem('📱 スマホ用ボタンを置き直す', 'setupMobileButton')\n    .addToUi();\n  try { setupMobileButton_(); } catch (err) {}\n}\n\n// 📱 「ランク」タブにチェックボックスを置く（無ければ「ランク」タブも作る）\nfunction setupMobileButton_() {\n  const ss = ss_();\n  let sh = ss.getSheetByName(RANK_SHEET);\n  if (!sh) {\n    const cur = ss.getActiveSheet();\n    sh = ss.insertSheet(RANK_SHEET, ss.getNumSheets());\n    if (cur) cur.activate();\n  }\n  const label = sh.getRange(BTN_LABEL_CELL);\n  if (label.getValue() !== BTN_LABEL) label.setValue(BTN_LABEL).setFontWeight('bold');\n  const b = sh.getRange(BTN_CELL);\n  const dv = b.getDataValidation();\n  if (!dv || dv.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.CHECKBOX) b.insertCheckboxes();\n  return sh;\n}\n\nfunction setupMobileButton() {\n  setupMobileButton_();\n  ss_().toast('「' + RANK_SHEET + '」タブの ' + BTN_CELL + ' にチェックボックスを置きました', '📱 ' + STORE_NAME, 5);\n}\n\n// 📱 スマホアプリでも動く：チェックボックスをタップ、またはA・B列を貼り付け／編集したとき\nfunction onEdit(e) {\n  if (!e || !e.range) return;\n  const sh = e.range.getSheet();\n  if (sh.getName() !== RANK_SHEET) return;\n  const b = sh.getRange(BTN_CELL);\n  const isBtn = e.range.getRow() === b.getRow() && e.range.getColumn() === b.getColumn() &&\n                e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;\n  if (isBtn) {\n    if (String(e.value).toUpperCase() !== 'TRUE') return;\n  } else if (e.range.getColumn() > 2) {\n    return;                                       // A・B列以外の編集は無視\n  }\n  const res = runColor_();\n  sh.getRange(STATUS_CELL).setValue(\n    (res.ok ? '✅ ' : '⚠ ') + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'M/d HH:mm') + '  ' + res.msg);\n  if (isBtn) b.setValue(false);\n}\n\nfunction ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }\n\nfunction layoutSheet_() {\n  if (LAYOUT_SHEET) return ss_().getSheetByName(LAYOUT_SHEET);\n  return ss_().getSheets().find(function (s) {\n    const n = s.getName();\n    return n !== RANK_SHEET && n !== PRED_SHEET;\n  });\n}\n\nfunction isNo_(v) {\n  const t = String(v).trim();\n  if (!/^\\d+$/.test(t)) return null;\n  const n = parseInt(t, 10);\n  return n >= MIN_NO && n <= MAX_NO ? n : null;\n}\n\n// ランク表：A列＝台番、B列＝SS・S〜E、E列＝狙い（★本命／▽後回し）\nconst AIM_ = {};\nfunction readRanks_() {\n  const sh = ss_().getSheetByName(RANK_SHEET);\n  const map = {};\n  Object.keys(AIM_).forEach(function (k) { delete AIM_[k]; });\n  if (!sh) return map;\n  sh.getDataRange().getValues().forEach(function (r) {\n    const no = parseInt(String(r[0]).trim(), 10);\n    const g = String(r[1]).trim().toUpperCase();\n    if (no && /^(SS|[SABCDE])$/.test(g)) {\n      map[no] = g;\n      const a = String(r[4] || '').trim();\n      if (a.indexOf('★★') === 0) AIM_[no] = 'super'; else if (a.indexOf('★') === 0) AIM_[no] = 'star'; else if (a.indexOf('▽') === 0) AIM_[no] = 'back';\n    }\n  });\n  return map;\n}\nconst BACK_FONT = '#868e96';        // ▽後回しの台番の字の色（灰色）\n\n// 背景色 → 'S'（赤っぽい） / 'A'（オレンジっぽい） / 'X'（青っぽい＝避けたい） / null\nfunction predGrade_(hex) {\n  hex = String(hex || '').toLowerCase();\n  if (hex === PRED_PAINT.S) return 'S';\n  if (hex === PRED_PAINT.A) return 'A';\n  if (hex === PRED_PAINT.X) return 'X';\n  const m = /^#([0-9a-f]{6})$/.exec(hex);\n  if (!m) return null;\n  const n = parseInt(m[1], 16);\n  const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;\n  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;\n  if (d < 0.1 || l > 0.95) return null;           // 白・灰色・ほぼ白は無視\n  let h;\n  if (max === r) h = ((g - b) / d) % 6;\n  else if (max === g) h = (b - r) / d + 2;\n  else h = (r - g) / d + 4;\n  h *= 60; if (h < 0) h += 360;\n  if (h >= 345 || h < 15) return 'S';             // 赤\n  if (h < 42) return 'A';                         // オレンジ\n  if (h >= 180 && h < 260) return 'X';            // 青・水色\n  return null;\n}\n\nconst PRED_RANK_ = { S: 0, A: 1, X: 2 }; // 同じ台番が複数マスあるときの優先（S＞A＞避け）\n\n// 予想タブ：台番マスの背景色から予想を読む\nfunction readPreds_() {\n  const sh = ss_().getSheetByName(PRED_SHEET);\n  const map = {};\n  if (!sh) return map;\n  const rg = sh.getDataRange();\n  const vals = rg.getValues(), bgs = rg.getBackgrounds();\n  for (let i = 0; i < vals.length; i++) {\n    for (let j = 0; j < vals[i].length; j++) {\n      const no = isNo_(vals[i][j]);\n      if (no === null) continue;\n      const g = predGrade_(bgs[i][j]);\n      if (g && (!map[no] || PRED_RANK_[g] < PRED_RANK_[map[no]])) map[no] = g;\n    }\n  }\n  return map;\n}\n\n// 台番ごとの色を決める\nfunction colorFor_(p, r) {\n  const top = (r === 'SS' || r === 'S' || r === 'A');\n  const key = r === 'SS' ? p + '+SS' : p + r;     // 予想 × ランクSS は別の色\n  if (p === 'X' && top) return { color: COLORS[key], kind: 'warn' };\n  if (p && top) return { color: COLORS[key], kind: 'both' };\n  if (p) return { color: COLORS['p' + p], kind: 'pred' };\n  if (r && COLORS['r' + r]) return { color: COLORS['r' + r], kind: 'rank' };\n  return null;\n}\n\nfunction paint_(preds, ranks) {\n  const sh = layoutSheet_();\n  const rg = sh.getDataRange();\n  const vals = rg.getValues(), bgs = rg.getBackgrounds();\n  const fws = rg.getFontWeights(), fcs = rg.getFontColors(), fls = rg.getFontLines();\n  const cnt = { both: 0, warn: 0, pred: 0, rank: 0, reset: 0, super: 0, star: 0, back: 0 };\n  for (let i = 0; i < vals.length; i++) {\n    for (let j = 0; j < vals[i].length; j++) {\n      const no = isNo_(vals[i][j]);\n      if (no === null) continue;\n      const c = (preds || ranks) ? colorFor_(preds && preds[no], ranks && ranks[no]) : null;\n      if (c) { bgs[i][j] = c.color; cnt[c.kind]++; }\n      else if (RESET_COLOR !== null) { bgs[i][j] = RESET_COLOR; cnt.reset++; }\n      // ★本命＝太字、▽後回し＝灰色の字（このスクリプトが付けた灰色だけ黒に戻す）\n      const aim = ranks ? AIM_[no] : null;\n      fws[i][j] = (aim === 'star' || aim === 'super') ? 'bold' : 'normal';\n      fls[i][j] = aim === 'super' ? 'underline' : 'none';\n      if (aim === 'back') fcs[i][j] = BACK_FONT;\n      else if (String(fcs[i][j]).toLowerCase() === BACK_FONT) fcs[i][j] = '#000000';\n      if (aim) cnt[aim]++;\n    }\n  }\n  rg.setBackgrounds(bgs);\n  rg.setFontWeights(fws);\n  rg.setFontColors(fcs);\n  rg.setFontLines(fls);\n  cnt.sheet = sh.getName();\n  return cnt;\n}\n\n// ===== メニューの処理 =====\n\nfunction makePredSheet() {\n  const ui = SpreadsheetApp.getUi();\n  if (ss_().getSheetByName(PRED_SHEET)) {\n    ui.alert('「' + PRED_SHEET + '」はもうあります。そのタブで予想を塗ってください。');\n    return;\n  }\n  const src = layoutSheet_();\n  const sh = src.copyTo(ss_()).setName(PRED_SHEET);\n  // 台番マスを白にしておく（ランクの色が残っていると予想と区別できないため）\n  const rg = sh.getDataRange();\n  const vals = rg.getValues(), bgs = rg.getBackgrounds();\n  for (let i = 0; i < vals.length; i++)\n    for (let j = 0; j < vals[i].length; j++)\n      if (isNo_(vals[i][j]) !== null) bgs[i][j] = '#ffffff';\n  rg.setBackgrounds(bgs);\n  sh.activate();\n  ui.alert('「' + PRED_SHEET + '」を作りました。\\n台番マスを 予想S → 赤、予想A → オレンジ、避けたい台 → 青 で塗ってください。');\n}\n\n// 色付けの本体（メニューとスマホ用ボタンの両方から使う）\nfunction runColor_() {\n  const ranks = readRanks_(), preds = readPreds_();\n  const nr = Object.keys(ranks).length, np = Object.keys(preds).length;\n  if (!nr && !np) {\n    return { ok: false, msg: 'ランクも予想も見つかりません（「' + RANK_SHEET + '」のA列＝台番・B列＝S〜E、「' + PRED_SHEET + '」を赤・オレンジ・青で塗る）' };\n  }\n  const c = paint_(preds, ranks);\n  return { ok: true, sheet: c.sheet, msg:\n    '★重なり ' + c.both + ' / ⚠避けたいのにSS/S/A ' + c.warn + ' / 予想だけ ' + c.pred + ' / ランクだけ ' + c.rank +\n    '（★★超本命 ' + c.super + ' / ★本命 ' + c.star + ' / ▽後回し ' + c.back + '。ランク表 ' + nr + ' 台・予想 ' + np + ' 台）' };\n}\n\nfunction colorAll() {\n  const res = runColor_();\n  if (!res.ok) { SpreadsheetApp.getUi().alert(res.msg); return; }\n  ss_().toast(res.msg, '🎨 ' + STORE_NAME + '「' + res.sheet + '」', 6);\n}\n\nfunction clearRankColors() {\n  const c = paint_(null, null);\n  ss_().toast('「' + c.sheet + '」の台番 ' + c.reset + ' マスの色を消しました', '🎨 ' + STORE_NAME, 5);\n}\n\nfunction showLegend() {\n  SpreadsheetApp.getUi().alert('色の見方',\n    '自分の予想\\n　S … 赤 / A … オレンジ / 避けたい … 青\\n\\n' +\n    'ランク\\n　SS … 濃い緑（別格）/ S … 緑 / A … 黄緑 / B … 黄色 / C〜E … 薄い水色\\n\\n' +\n    '★ 重なり（予想 × ランク）\\n' +\n    '　予想S × ランクSS … 濃いマゼンタ（最強の上）\\n' +\n    '　予想A × ランクSS … 濃い紫\\n' +\n    '　予想S × ランクS … 濃いピンク（最強）\\n' +\n    '　予想S × ランクA … 薄いピンク\\n' +\n    '　予想A × ランクS … 紫\\n' +\n    '　予想A × ランクA … 薄い紫\\n\\n' +\n    '⚠ 避けたい × ランクSS/S/A … 茶色（要注意）\\n\\n' +\n    '狙い（同じ機種の中）\\n　★★超本命 … 台番が太字＋下線 / ★本命 … 台番が太字 / ▽後回し … 台番が灰色の字',\n    SpreadsheetApp.getUi().ButtonSet.OK);\n}\n"; // v0.4.22：持ち主が実際に使っている「ランク × 自分の予想」版に差し替え（SS・狙い列に対応）
export const SHEET_COLOR_NAMES = { SS: "濃い緑", S: "緑", A: "黄緑", B: "黄色", C: "薄い水色", D: "薄い水色", E: "薄い水色" }; // v0.4.27：C〜Eを灰→薄い水色 // v0.4.20：11/30に変えた見やすい色（赤・オレンジは自分の予想用に空ける）。v0.4.21：SS（濃い紫）を追加し、EをDより濃い灰に
const GRADE_COLORS = { SS: "#7c4dff", S: "#f2d24b", A: "#9ece6a", B: "#4fd1c5", C: "#7aa2f7", D: "#c7cbd4", E: "#e5697a" };
const SLUMP_TAGS = { "粘られ凹み": { t: "🔥📉粘られ凹み", c: "#7aa2f7" }, "凹み": { t: "📉凹み", c: "#7aa2f7" }, "好調": { t: "📈好調", c: "#e5697a" }, "SAO2中盤": { t: "🎯前5日中盤", c: "#9ece6a" }, "SAO2凹み避け": { t: "⚠️凹み避け", c: "#e8b34c" } };
const PICK_BADGES = { "通路側角": { t: "📍通路側の角", c: "#4fd1c5" }, "強日列角端": { t: "🎯強日・列角の機種端", c: "#4fd1c5" }, "6連敗+": { t: "🔥6連敗+", c: "#9ece6a" }, "昨日誤爆": { t: "⚠️昨日誤爆", c: "#e8b34c" }, "即ヤメ勝": { t: "⚠️即ヤメ勝", c: "#8b93a3" } };
const PALETTE = ["#e8b34c", "#4fd1c5", "#e5697a", "#7aa2f7", "#9ece6a", "#bb9af7", "#f6a04d", "#5fd3bc", "#e0af68", "#7dcfff"];
function fiveBandColor(v) {
  if (v >= 75) return "#e5697a";
  if (v >= 60) return "#e8b34c";
  if (v >= 45) return "#9ece6a";
  if (v >= 30) return "#7aa2f7";
  return "#5a6272";
}
function markColor(mark) {
  if (mark === "☆" || mark === "◎") return "#e5484d";
  if (mark === "◯") return "#f2d24b";
  return "#9ece6a";
}
function fmt(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return "―";
  return Math.round(v).toLocaleString();
}
function fmtSigned(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return "―";
  return `${v >= 0 ? "+" : ""}${Math.round(v).toLocaleString()}`;
}
function errMsg(e) {
  return e && e.message ? e.message : String(e || "不明なエラー");
}

export function serializeOverall(s) {
  if (!s) return "";
  const out = ["機種\t平均差枚\t平均G数\t勝率\t出率"];
  const val = (v, hidden) => (hidden ? "-" : v === null || v === undefined ? "" : v);
  s.modelRows.filter((r) => !r.isVariety).forEach((r) => out.push([r.name, val(r.avgSada, r.hiddenNegative), val(r.avgGsu), r.total ? `${r.wins}/${r.total}` : "", r.shutsu === null ? "-" : `${r.shutsu}%`].join("\t")));
  const v = s.modelRows.filter((r) => r.isVariety);
  if (v.length) {
    out.push("バラエティ（1台設置機種）", "機種\t台番\t差枚\tG数\t出率");
    v.forEach((r) => out.push([r.name, r.no, val(r.avgSada, r.hiddenNegative), val(r.avgGsu), r.shutsu === null ? "-" : `${r.shutsu}%`].join("\t")));
  }
  if (s.digitRows && s.digitRows.length) {
    out.push("末尾別データ", "末尾\t平均差枚\t平均G数\t勝率\t出率");
    s.digitRows.forEach((r) => out.push([r.name, val(r.avgSada, r.hiddenNegative), val(r.avgGsu), r.total ? `${r.wins}/${r.total}` : "", r.shutsu === null ? "-" : `${r.shutsu}%`].join("\t")));
  }
  return out.join("\n");
}
function serializeAnaslo(rows) {
  const a = rows.filter((r) => r.src !== "m");
  if (!a.length) return "";
  return ["機種名\t台番号\tG数\t差枚\tBB\tRB", ...a.map((r) => [r.m, r.no, r.g ?? "", r.s ?? "", r.bb ?? "", r.rb ?? ""].join("\t"))].join("\n");
}

const S = {
  card: { background: "#1b212b", border: "1px solid #2a323f", borderRadius: 10, padding: 14, marginBottom: 14, minWidth: 0, maxWidth: "100%", boxSizing: "border-box" },
  h: { fontSize: 13, fontWeight: 700, color: "#c7cbd4", marginBottom: 4 },
  note: { fontSize: 11, color: "#5a6272", marginBottom: 10, lineHeight: 1.6 },
  input: { background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "7px 8px", color: "#e7e9ee", fontSize: 13, boxSizing: "border-box", maxWidth: "100%" },
  textarea: { width: "100%", background: "#0e1218", border: "1px solid #2a323f", borderRadius: 6, padding: 8, color: "#d7dae0", fontSize: 11.5, lineHeight: 1.5, resize: "vertical", boxSizing: "border-box", marginBottom: 10, fontFamily: "'JetBrains Mono','Menlo',monospace" },
  btn: (bg, fg = "#12161d") => ({ background: bg, color: fg, border: "none", borderRadius: 8, padding: "9px 12px", fontWeight: 700, fontSize: 13, cursor: "pointer" }),
  ghost: { background: "none", border: "1px solid #2a323f", borderRadius: 6, color: "#8b93a3", padding: "5px 10px", fontSize: 11, cursor: "pointer" },
  row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 12, background: "#12161d", border: "1px solid #232b37", borderRadius: 6, padding: "6px 8px", minWidth: 0, wordBreak: "break-all" },
  th: { padding: "4px 6px", color: "#5a6272", fontWeight: 600, textAlign: "left", whiteSpace: "nowrap", borderBottom: "1px solid #2a323f" },
  td: { padding: "4px 6px", borderBottom: "1px solid #1c2129", whiteSpace: "nowrap" },
};
function Status({ s }) {
  if (!s) return null;
  return <div style={{ marginTop: 8, fontSize: 11.5, color: s.type === "ok" ? "#9ece6a" : s.type === "warn" ? "#e8b34c" : "#e5697a", whiteSpace: "pre-wrap" }}>{s.msg}</div>;
}
function Collapse({ title, defaultOpen = false, children, right, flush }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={flush ? { ...S.card, marginBottom: 0 } : S.card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <button onClick={() => setOpen((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: "#c7cbd4", fontWeight: 700, fontSize: 13, cursor: "pointer", padding: 0, textAlign: "left" }}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{title}
        </button>
        {right}
      </div>
      {open && <div style={{ marginTop: 10 }}>{children}</div>}
    </div>
  );
}

// 機種名を1つずつ追加・削除するチップ入力（イベント対象機種・ページの正式名称で使用）
// options: [{ key, name, count }]（台数の多い順）。プルダウンで選ぶか、新台などは手入力で追加する。
function ModelChips({ names, onAdd, onRemove, placeholder, options, resolve, icon = "🎯" }) {
  const [v, setV] = useState("");
  const add = () => { const t = v.trim(); if (!t) return; onAdd(t); setV(""); };
  const chosen = new Set(names.map((n) => (resolve ? resolve(n) : n)));
  const opts = (options || []).filter((o) => !chosen.has(o.key));
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
        {names.map((n) => (
          <span key={n} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, background: "rgba(232,179,76,0.10)", border: "1px solid #3a3320", borderRadius: 999, padding: "2px 6px 2px 8px" }}>
            {icon ? `${icon} ` : ""}{n}<button onClick={() => onRemove(n)} style={{ background: "none", border: "none", color: "#5a6272", cursor: "pointer", padding: 0, display: "flex" }}><X size={10} /></button>
          </span>
        ))}
        {!names.length && <span style={{ fontSize: 11, color: "#5a6272" }}>未登録</span>}
      </div>
      <select value="" onChange={(e) => { if (e.target.value) onAdd(e.target.value); }} style={{ ...S.input, width: "100%", fontSize: 12, padding: "6px 8px", marginBottom: 6 }}>
        <option value="">{opts.length ? `▼ 機種を選んで追加（台数の多い順・${opts.length}機種）` : "（民レポ・アナスロを貼ると機種が選べます）"}</option>
        {opts.map((o) => <option key={o.key} value={o.name}>{o.name}{o.count ? `（${o.count}台）` : ""}</option>)}
      </select>
      <div style={{ display: "flex", gap: 6 }}>
        <input list="model-names" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder={placeholder || "機種名を入力（候補が出ます）"} style={{ ...S.input, flex: 1, fontSize: 12, padding: "5px 8px" }} />
        <button style={S.ghost} onClick={add}>追加</button>
      </div>
    </div>
  );
}

export default function App() {
  // ---- 保存データ（ref が常に最新・state は画面表示用）----
  const kvRef = useRef({ ...KV_DEFAULTS });
  const [kv, setKv] = useState({ ...KV_DEFAULTS });
  const rawRef = useRef({}); // { date: packedDay }
  const [raw, setRaw] = useState({});
  const ovrRef = useRef({}); // { date: { modelRows, digitRows } }
  const [ovr, setOvr] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [loadErrors, setLoadErrors] = useState([]);
  const [notice, setNotice] = useState(null);

  // ---- 画面状態 ----
  const [viewMode, setViewMode] = useState("overall"); // "common" | "overall" | "page"
  const [activePageId, setActivePageId] = useState(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState(false);

  // ---- 読み込み ----
  useEffect(() => {
    (async () => {
      const errors = [];
      if (!storage.ready) errors.push("Firebaseが未設定です。src/firebase.js に玉屋本店用プロジェクトの設定を貼ってください（今は保存・読み込みできません）。");
      const nextKv = { ...KV_DEFAULTS };
      if (storage.ready) {
        await Promise.all(Object.values(KEYS).map(async (key) => {
          try {
            const r = await storage.get(key);
            if (r && r.value) nextKv[key] = JSON.parse(r.value);
          } catch (e) { errors.push(`${key} の読み込みに失敗：${errMsg(e)}`); }
        }));
        const loadWeekly = async (prefix, indexKey, label) => {
          const out = {};
          let dates = [];
          try {
            const idx = await storage.get(indexKey);
            if (idx && idx.value) dates = JSON.parse(idx.value);
          } catch (e) { errors.push(`${label}の索引の読み込みに失敗：${errMsg(e)}`); }
          const weeks = Array.from(new Set(dates.map(weekStartOf)));
          await Promise.all(weeks.map(async (w) => {
            try {
              const r = await storage.get(prefix + w);
              if (r && r.value) Object.assign(out, JSON.parse(r.value));
            } catch (e) { errors.push(`${label}（${w}の週）の読み込みに失敗：${errMsg(e)}`); }
          }));
          return out;
        };
        const [rawData, ovrData] = await Promise.all([loadWeekly(RAW_PREFIX, RAW_INDEX, "アナスロ"), loadWeekly(OVR_PREFIX, OVR_INDEX, "民レポ")]);
        rawRef.current = rawData; setRaw(rawData);
        ovrRef.current = ovrData; setOvr(ovrData);
      }
      kvRef.current = nextKv; setKv(nextKv);
      if (nextKv[KEYS.pages].length) setActivePageId(nextKv[KEYS.pages][0].id);
      setLoadErrors(errors);
      setLoaded(true);
    })();
  }, []);

  // ---- 書き込み：ref を await の前に同期更新 → キュー経由で保存 → 成功後に画面へ反映 ----
  const commitKV = useCallback(async (key, updater) => {
    const prev = kvRef.current[key];
    const next = updater(prev);
    kvRef.current = { ...kvRef.current, [key]: next };
    try {
      await storage.set(key, JSON.stringify(next));
      setKv((s) => ({ ...s, [key]: next }));
      return { ok: true };
    } catch (e) {
      if (kvRef.current[key] === next) kvRef.current = { ...kvRef.current, [key]: prev };
      setNotice({ type: "error", msg: `保存に失敗しました（${key}）：${errMsg(e)}` });
      return { ok: false, error: errMsg(e) };
    }
  }, []);

  const writeWeekly = useCallback(async (kind, date, value) => {
    const ref = kind === "raw" ? rawRef : ovrRef;
    const prefix = kind === "raw" ? RAW_PREFIX : OVR_PREFIX;
    const indexKey = kind === "raw" ? RAW_INDEX : OVR_INDEX;
    const setter = kind === "raw" ? setRaw : setOvr;
    const prevVal = ref.current[date];
    const next = { ...ref.current };
    if (value === null || value === undefined) delete next[date]; else next[date] = value;
    ref.current = next;
    const ws = weekStartOf(date);
    const bucket = {};
    Object.keys(next).forEach((d) => { if (weekStartOf(d) === ws) bucket[d] = next[d]; });
    const index = Object.keys(next).sort();
    try {
      if (Object.keys(bucket).length) await storage.set(prefix + ws, JSON.stringify(bucket));
      else await storage.delete(prefix + ws);
      await storage.set(indexKey, JSON.stringify(index));
      setter(ref.current);
      return { ok: true };
    } catch (e) {
      if (ref.current[date] === value || (value == null && !(date in ref.current))) {
        const r = { ...ref.current };
        if (prevVal === undefined) delete r[date]; else r[date] = prevVal;
        ref.current = r;
      }
      return { ok: false, error: errMsg(e) };
    }
  }, []);

  const bulkWriteWeekly = useCallback(async (kind, data) => {
    const ref = kind === "raw" ? rawRef : ovrRef;
    const prefix = kind === "raw" ? RAW_PREFIX : OVR_PREFIX;
    const indexKey = kind === "raw" ? RAW_INDEX : OVR_INDEX;
    const next = { ...ref.current, ...data };
    ref.current = next;
    const weeks = Array.from(new Set(Object.keys(data).map(weekStartOf)));
    for (const w of weeks) {
      const bucket = {};
      Object.keys(next).forEach((d) => { if (weekStartOf(d) === w) bucket[d] = next[d]; });
      await storage.set(prefix + w, JSON.stringify(bucket));
    }
    await storage.set(indexKey, JSON.stringify(Object.keys(next).sort()));
    (kind === "raw" ? setRaw : setOvr)(next);
  }, []);

  const pushUndo = useCallback((entry) => {
    const e = { id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, ts: Date.now(), ...entry };
    if (JSON.stringify(e).length > 250000) return; // 大きすぎる取り消し情報は保存しない
    commitKV(KEYS.undo, (prev) => [e, ...(prev || [])].slice(0, 8));
  }, [commitKV]);

  // ---- 派生データ ----
  const pages = kv[KEYS.pages];
  const aliases = kv[KEYS.aliases];
  const noModel = kv[KEYS.noModel];
  const gtypes = kv[KEYS.gtype];
  const dateEvent = kv[KEYS.dateEvent];
  const closedSet = useMemo(() => new Set(kv[KEYS.closed].map((c) => c.date)), [kv]);
  const noDataSet = useMemo(() => new Set((kv[KEYS.noData] || []).map((c) => c.date)), [kv]);
  // 予想日を決める時に飛ばす日（データなし＋すでに民レポがある＝終わった日）
  const skipTargetSet = useMemo(() => new Set([...noDataSet, ...Object.keys(ovr)]), [noDataSet, ovr]);
  const strongNames = useMemo(() => new Set(kv[KEYS.strong].map((s) => s.name)), [kv]);
  const semiNames = useMemo(() => new Set(kv[KEYS.semi].map((s) => s.name)), [kv]);
  const resolve = useMemo(() => makeResolver(aliases), [aliases]);
  const eventsOn = useCallback((d) => splitNames(dateEvent[d]), [dateEvent]);
  const eventTargets = kv[KEYS.eventTargets];
  const dateEventTargets = kv[KEYS.dateEventTargets];
  const isStrong = useCallback((d) => eventsOn(d).some((n) => strongNames.has(n)), [eventsOn, strongNames]);
  const isSemi = useCallback((d) => !isStrong(d) && eventsOn(d).some((n) => semiNames.has(n)), [eventsOn, isStrong, semiNames]);
  const targetsOn = useCallback((d) => eventTargetsOn(d, eventsOn(d), eventTargets, dateEventTargets, resolve), [eventsOn, eventTargets, dateEventTargets, resolve]);
  const isTargetOn = useCallback((d, modelKey) => [...targetsOn(d).values()].some((set) => set.has(modelKey)), [targetsOn]);
  const rawDates = useMemo(() => Object.keys(raw).sort(), [raw]);
  const ovrDates = useMemo(() => Object.keys(ovr).sort(), [ovr]);
  const allDays = useMemo(() => rawDates.map((date) => ({
    date,
    rows: classifyBlankRows(unpackDay(raw[date]).map((r) => ({ ...r, em: effectiveModelName(r, noModel) })), ovr[date], resolve),
  })), [rawDates, raw, noModel, ovr, resolve]);
  const gtypeOf = useCallback((mk) => gtypeOfEntry(gtypes[mk]), [gtypes]);
  const storeLevelFn = useMemo(() => buildStoreLevel(ovr).fn, [ovr]);
  const weekPlay = useMemo(() => buildWeekPlay(ovr, resolve), [ovr, resolve]);
  // v0.4.15：オススメ予想用。イベント対象の日（3*3など）と強い日は、イベントのせいで回されるので週平均から外す
  //   （10/28の実データ：対象機種はその日いつもより約4%多く回される）
  const weekPlayRec = useMemo(() => buildWeekPlay30(ovr, resolve, { skip: (d, k) => isStrong(d) || isTargetOn(d, k) }), [ovr, resolve, isStrong, isTargetOn]);
  const weekRecMap = kv[KEYS.weekRec] || KV_DEFAULTS[KEYS.weekRec];
  const weekRecFn = useCallback((k, d) => (weekRecMap[weekStartOf2(d)] || []).some((n) => resolve(n) === k), [weekRecMap, resolve]);
  const [recWeekDate, setRecWeekDate] = useState(todayStr());
  const [recStatus, setRecStatus] = useState(null);
  const recWeek = weekStartOf2(recWeekDate);
  const setWeekRec = useCallback(async (w, updater) => {
    const r = await commitKV(KEYS.weekRec, (prev) => {
      const next = { ...(prev || {}) };
      const list = updater(next[w] || []);
      if (list.length) next[w] = list; else delete next[w];
      return next;
    });
    setRecStatus(r.ok ? { type: "ok", msg: "保存しました。" } : null);
  }, [commitKV]);
  const profileByKey = useMemo(() => {
    const m = {};
    Object.keys(SETTING_PROFILES).forEach((n) => { m[resolve(n)] = SETTING_PROFILES[n]; });
    return m;
  }, [resolve]);
  // 機種キー → 表示名（民レポの表記を優先）
  const displayNameOf = useMemo(() => {
    const m = {};
    allDays.forEach((d) => d.rows.forEach((r) => { const k = resolve(r.em); if (!m[k]) m[k] = r.em; }));
    ovrDates.forEach((d) => ovr[d].modelRows.forEach((r) => { m[resolve(r.name)] = r.name; }));
    return m;
  }, [allDays, ovrDates, ovr, resolve]);
  // プルダウン用：機種（表記ゆれは1つ）・直近の台数の多い順
  const modelOptions = useMemo(() => {
    const count = {};
    const latest = allDays.length ? allDays[allDays.length - 1] : null;
    if (latest) latest.rows.forEach((r) => { const k = resolve(r.em); count[k] = (count[k] || 0) + 1; });
    const lastOvr = ovrDates.length ? ovr[ovrDates[ovrDates.length - 1]] : null;
    if (lastOvr) lastOvr.modelRows.forEach((r) => { const k = resolve(r.name); if (!count[k]) count[k] = r.total || 1; });
    const keys = new Set(Object.keys(displayNameOf));
    return [...keys].map((k) => ({ key: k, name: displayNameOf[k], count: count[k] || 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ja"));
  }, [allDays, ovrDates, ovr, resolve, displayNameOf]);
  // v0.4.15：今週のおすすめ予想。その週の月曜〜前日（今日まで）で、機種のいつもより回されている順。
  //   イベント対象の日・強い日はその機種の平均から外し、何があったかは理由として表示する。
  const recPredict = useMemo(() => {
    const until = addDays(recWeek, 7);
    const target = until <= todayStr() ? until : addDays(todayStr(), 1);
    const keys = new Set();
    const days = Object.keys(ovr).filter((d) => d >= recWeek && d < target).sort();
    days.forEach((d) => ovr[d].modelRows.forEach((r) => { if (!r.isVariety && r.total >= 3) keys.add(resolve(r.name)); }));
    const registered = new Set((weekRecMap[recWeek] || []).map((n) => resolve(n)));
    const rot2 = weekPlayRec.topOfWeek(addDays(recWeek, -14));
    const out = [];
    keys.forEach((k) => {
      const { v: pv, n } = weekPlayRec.rangeOf(k, recWeek, target);
      const events = days.filter((d) => isTargetOn(d, k)).map((d) => `🎯${md(d)}対象`);
      const strongs = days.filter((d) => isStrong(d)).length;
      out.push({ key: k, name: displayNameOf[k] || k, pv, n, pct: pv === null ? null : pv - 1, hot: false, rot2: rot2.has(k), events, strongs, registered: registered.has(k) });
    });
    out.sort((a, b) => (b.pv ?? -9) - (a.pv ?? -9));
    const withV = out.filter((x) => x.pv !== null); const nHot = Math.max(1, Math.round(withV.length * 0.2)); withV.slice(0, nHot).forEach((x) => { x.hot = true; });
    return { list: out, days: days.length, target, regCount: registered.size };
  }, [recWeek, ovr, resolve, weekPlayRec, displayNameOf, weekRecMap, isTargetOn, isStrong]);
  const [recShowAll, setRecShowAll] = useState(false);
  const knownModelNames = useMemo(() => {
    const set = new Set();
    allDays.forEach((d) => d.rows.forEach((r) => set.add(r.em)));
    ovrDates.forEach((d) => ovr[d].modelRows.forEach((r) => set.add(r.name)));
    return Array.from(set).sort();
  }, [allDays, ovrDates, ovr]);

  // ---- 民レポ×アナスロの照合（同じ日がある時）→ バラエティの別名・G数の種類を自動反映 ----
  const autoReconcile = useCallback(async (date) => {
    const o = ovrRef.current[date];
    const r = rawRef.current[date];
    if (!o || !r) return null;
    const res0 = makeResolver(kvRef.current[KEYS.aliases]);
    const rows = reconRows(r, kvRef.current[KEYS.noModel], o, res0);
    if (!rows.length) return null; // アナスロが無い日（代用だけ）は照合しない
    const rec = reconcileSameDay(o, rows, res0);
    // 民レポとアナスロが同じ日のデータだと確認できた時だけ、別名・台番号の対応・G数の種類を自動登録する
    const sameDay = driftLevel(compareMinrepoAnaslo(o, rows, res0)) === "ok";
    if (!sameDay) return { ...rec, varietyAliases: [], varietyNoMaps: [], notSameDay: true };
    const newAliases = {};
    rec.varietyAliases.forEach((v) => { newAliases[normalizeModelName(v.anasloName)] = v.minrepoName; });
    if (Object.keys(newAliases).length) await commitKV(KEYS.aliases, (prev) => ({ ...prev, ...newAliases }));
    // アナスロでは多台数の機種と同じ名前なのに、民レポではバラエティ（別機種の1台）として載っている台 → 台番号で振り分け
    const newNoMaps = {};
    rec.varietyNoMaps.forEach((v) => {
      const cur = kvRef.current[KEYS.noModel][v.no];
      if (!cur || normalizeModelName(cur.model) !== normalizeModelName(v.model)) newNoMaps[v.no] = { model: v.model, anasloName: v.anasloName, since: date };
    });
    if (Object.keys(newNoMaps).length) await commitKV(KEYS.noModel, (prev) => ({ ...prev, ...newNoMaps }));
    const res1 = makeResolver(kvRef.current[KEYS.aliases]);
    const rows1 = Object.keys(newNoMaps).length ? reconRows(r, kvRef.current[KEYS.noModel], o, res0) : rows;
    const rec2 = Object.keys(newAliases).length || Object.keys(newNoMaps).length ? reconcileSameDay(o, rows1, res1) : rec;
    const updates = {};
    rec2.gtypes.forEach((g) => {
      const t = gtypeFromRatio(g.ratio);
      if (!t) return;
      const k = res1(g.name);
      updates[k] = { t, ratio: g.ratio };
    });
    if (Object.keys(updates).length) {
      await commitKV(KEYS.gtype, (prev) => {
        const next = { ...prev };
        Object.entries(updates).forEach(([k, u]) => {
          const e = next[k] && next[k].dates ? { ...next[k] } : { normal: 0, total: 0, dates: [] };
          if (e.dates.includes(date)) return; // 同じ日を二重に数えない
          e[u.t] = (e[u.t] || 0) + 1;
          e.dates = [...e.dates, date].slice(-60);
          e.lastRatio = Math.round(u.ratio * 1000) / 1000;
          e.lastDate = date;
          next[k] = e;
        });
        return next;
      });
    }
    return { ...rec2, varietyAliases: rec.varietyAliases, varietyNoMaps: rec.varietyNoMaps }; // 今回自動で照合したバラエティ台を報告する
  }, [commitKV]);

  // =========================================================================
  // 共通設定：入力フォーム
  // =========================================================================
  const [ovrDate, setOvrDate] = useState(todayStr());
  const [ovrText, setOvrText] = useState("");
  const [ovrStatus, setOvrStatus] = useState(null);
  const [anaDate, setAnaDate] = useState(todayStr());
  const [anaText, setAnaText] = useState("");
  const [anaStatus, setAnaStatus] = useState(null);
  const [anaDup, setAnaDup] = useState(null);
  const [kbDate, setKbDate] = useState(todayStr());
  const [kbText, setKbText] = useState("");
  const [kbModel, setKbModel] = useState("");
  const [kbStatus, setKbStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  function loadOvrDate(d) {
    setOvrDate(d);
    setOvrText(ovrRef.current[d] ? serializeOverall(ovrRef.current[d]) : "");
    setOvrStatus(ovrRef.current[d] ? { type: "ok", msg: `${d} は登録済みです。編集用に読み込みました（保存すると上書き）。` } : null);
  }
  function loadAnaDate(d) {
    setAnaDate(d);
    setAnaDup(null);
    const rows = rawRef.current[d] ? unpackDay(rawRef.current[d]) : [];
    setAnaText(serializeAnaslo(rows));
    const a = rows.filter((r) => r.src !== "m").length;
    const m = rows.length - a;
    setAnaStatus(rows.length ? { type: "ok", msg: `${d}：アナスロ${a}台${m ? `・個別台の代用${m}台` : ""}が登録済み。` } : null);
  }

  async function handleSaveOverall() {
    if (busy) return;
    const parsed = parseOverallSummary(ovrText);
    if (!parsed.modelRows.length && !parsed.digitRows.length) { setOvrStatus({ type: "error", msg: "データを読み取れませんでした。民レポの表をそのまま貼り付けてください。" }); return; }
    if (closedSet.has(ovrDate)) { setOvrStatus({ type: "error", msg: `${ovrDate} は店休日として登録されています。` }); return; }
    setBusy(true);
    const res = await writeWeekly("ovr", ovrDate, parsed);
    setBusy(false);
    if (!res.ok) { setOvrStatus({ type: "error", msg: `保存に失敗しました：${res.error}` }); return; }
    const v = parsed.modelRows.filter((r) => r.isVariety).length;
    let msg = `${ovrDate} の民レポを保存しました（機種${parsed.modelRows.length - v}・バラエティ${v}・末尾${parsed.digitRows.length}）。`;
    const rec = await autoReconcile(ovrDate);
    if (rec) msg += reconcileSummary(rec);
    const dw = driftWarning(ovrDate);
    msg += blankSummary(ovrDate);
    if (noDataSet.has(ovrDate)) msg += `\n${ovrDate} は「データなし」のままです（台ごとのデータが無いため。アナスロか個別台を保存すると自動で外れます）。`;
    setOvrStatus({ type: dw ? "warn" : "ok", msg: msg + (dw || "") });
    setOvrText("");
    setOvrDate(nextOpenDate(ovrDate, closedSet));
  }

  async function handleSaveAnaslo(force) {
    if (busy) return;
    const { rows, dupNos } = parseAnaslo(anaText);
    if (!rows.length) { setAnaStatus({ type: "error", msg: "データを読み取れませんでした。アナスロの表をそのまま貼り付けてください。" }); return; }
    if (dupNos.length) { setAnaStatus({ type: "error", msg: `同じ台番号が2回出てきます：${dupNos.slice(0, 10).join(", ")}。貼り付け範囲を確認してください。` }); return; }
    if (closedSet.has(anaDate)) { setAnaStatus({ type: "error", msg: `${anaDate} は店休日として登録されています。` }); return; }
    if (!force) {
      const fp = fingerprintRows(rows);
      const hit = Object.keys(rawRef.current).find((d) => d !== anaDate && fingerprintRows(unpackDay(rawRef.current[d]).filter((r) => r.src !== "m")) === fp);
      if (hit) { setAnaDup(hit); return; }
    }
    setAnaDup(null);
    const existing = rawRef.current[anaDate] ? unpackDay(rawRef.current[anaDate]) : [];
    const anaNos = new Set(rows.filter((r) => !isFillableRow({ ...r, src: "a" })).map((r) => r.no)); // 数字があるアナスロの台（全部0・G数が空の台は個別台で埋められる）
    const keptManual = existing.filter((r) => r.src === "m" && !anaNos.has(r.no)); // アナスロに無い・欠けている台の代用データは残す
    const keptNos = new Set(keptManual.map((r) => r.no));
    const replaced = existing.filter((r) => r.src === "m" && anaNos.has(r.no)).length;
    const all = [...rows.filter((r) => !keptNos.has(r.no)).map((r) => ({ ...r, src: "a" })), ...keptManual];
    const blankCount = rows.filter((r) => isBlankRow({ ...r, src: "a" }) && !keptNos.has(r.no)).length;
    const noGRows = rows.filter((r) => isNoGRow({ ...r, src: "a" }) && !keptNos.has(r.no));
    setBusy(true);
    const res = await writeWeekly("raw", anaDate, packDay(all));
    setBusy(false);
    if (!res.ok) { setAnaStatus({ type: "error", msg: `保存に失敗しました：${res.error}` }); return; }
    let msg = `${anaDate} のアナスロを保存しました（${rows.length}台${replaced ? `・個別台の代用${replaced}台を上書き` : ""}${keptNos.size ? `・欠けている${keptNos.size}台は個別台の代用データを使用` : ""}）。`;
    if (blankCount) msg += blankSummary(anaDate);
    if (noGRows.length) {
      const byModel = {};
      noGRows.forEach((r) => { byModel[r.m] = (byModel[r.m] || 0) + 1; });
      msg += `\n⚠️ G数が空の台が${noGRows.length}台あります（アナスロのエラー）：${Object.entries(byModel).map(([m, n]) => `${m} ${n}台`).join("、")}。このままだと記号・期待度が出ないので、民レポの機種ページの表を③個別台に貼って埋めてください。`;
    }
    const rec = await autoReconcile(anaDate);
    if (rec) msg += reconcileSummary(rec);
    const dw = driftWarning(anaDate);
    msg += await clearNoDataOn(anaDate);
    setAnaStatus({ type: dw ? "warn" : "ok", msg: msg + (dw || "") });
    setAnaText("");
    setAnaDate(nextOpenDate(anaDate, closedSet));
  }

  async function handleSaveIndividual() {
    if (busy) return;
    const parsed = parseMinRepoIndividual(kbText);
    const model = (parsed.model || kbModel || "").trim();
    if (!model) { setKbStatus({ type: "error", msg: "機種名が分かりません。表の上の「○○ データ一覧」の行も一緒に貼るか、機種名を入力してください。" }); return; }
    if (!parsed.rows.length) { setKbStatus({ type: "error", msg: "台番号の行を読み取れませんでした。" }); return; }
    if (closedSet.has(kbDate)) { setKbStatus({ type: "error", msg: `${kbDate} は店休日として登録されています。` }); return; }
    const existing = rawRef.current[kbDate] ? unpackDay(rawRef.current[kbDate]) : [];
    const anaNos = new Set(existing.filter((r) => r.src !== "m" && !isFillableRow(r)).map((r) => r.no)); // 全部0（稼働なし・欠け）・G数が空のアナスロの台は個別台で埋められる
    const newNos = new Set(parsed.rows.map((r) => r.no));
    const toAdd = parsed.rows.filter((r) => !anaNos.has(r.no));
    const skipped = parsed.rows.length - toAdd.length;
    const addNos = new Set(toAdd.map((r) => r.no));
    // 同じ台番号の古い代用データと、欠けていたアナスロの行（数字なし）は、今回の個別台データに置き換える
    const kept = existing.filter((r) => !(addNos.has(r.no) && (r.src === "m" || isFillableRow(r))) && !(r.src === "m" && newNos.has(r.no)));
    const all = [...kept, ...toAdd.map((r) => ({ m: r.m || model, no: r.no, g: r.g, s: r.s, bb: r.bb, rb: r.rb, src: "m" }))];
    setBusy(true);
    let res = { ok: true };
    if (toAdd.length) res = await writeWeekly("raw", kbDate, packDay(all));
    if (!res.ok) { setBusy(false); setKbStatus({ type: "error", msg: `保存に失敗しました：${res.error}` }); return; }
    // 台番号→機種の対応を覚える（アナスロが別の名前でまとめて出している台だけ）
    // v0.3.11：同じ日のアナスロに数字がある台だけで判断する（数字が同じ＝同じ台と確認できた時だけ）。
    // 以前は近い別の日のアナスロを見ていたため、台の配置が違う日の機種名で間違って覚えることがあった。
    const res0 = makeResolver(kvRef.current[KEYS.aliases]);
    const learnedMap = {};
    parsed.rows.forEach((r) => {
      const a = existing.find((x) => x.no === r.no && x.src !== "m" && !isBlankRow(x)); // G数が空の台も差枚で同じ台か確かめられる
      if (!a || res0(a.m) === res0(r.m || model)) return;
      const same = a.s === r.s || Math.abs((a.s ?? 0) - (r.s ?? 0)) <= Math.max(30, Math.abs(r.s ?? 0) * 0.03);
      if (same) learnedMap[r.no] = { model: r.m || model, anasloName: a.m, since: kbDate };
    });
    if (Object.keys(learnedMap).length) await commitKV(KEYS.noModel, (prev) => ({ ...prev, ...learnedMap }));
    setBusy(false);
    const label = toAdd.some((r) => r.m) ? toAdd.map((r) => `${r.no}番 ${r.m || model}`).join("・") : `「${model}」`;
    const skippedInfo = parsed.rows.filter((r) => anaNos.has(r.no)).slice(0, 5).map((r) => { const a = existing.find((x) => x.no === r.no && x.src !== "m"); return a ? `${r.no}番（アナスロ：G${fmt(a.g)}・差枚${fmtSigned(a.s)}）` : `${r.no}番`; }).join("、");
    let msg = toAdd.length ? `${kbDate} ${label}${toAdd.some((r) => r.m) ? " " : ""}${toAdd.length}台分を代用データとして保存しました（後でアナスロが入ると自動で上書き）。` : `${kbDate} はアナスロに数字が入っているため、代用データは保存していません：${skippedInfo}`;
    if (skipped && toAdd.length) msg += `\n${skipped}台はアナスロ登録済みのため保存していません。`;
    if (toAdd.length) msg += await clearNoDataOn(kbDate);
    if (Object.keys(learnedMap).length) msg += `\n台番号${Object.keys(learnedMap).join("・")}を「${model}」として覚えました（アナスロでは「${Object.values(learnedMap)[0].anasloName}」と表示されている台）。`;
    setKbStatus({ type: "ok", msg });
    setKbText("");
    setKbDate(nextOpenDate(kbDate, closedSet));
  }

  // 全部0の台の内訳（稼働なし／欠け）を説明する文
  function blankSummary(date) {
    const r = rawRef.current[date];
    if (!r) return "";
    const res0 = makeResolver(kvRef.current[KEYS.aliases]);
    const o = ovrRef.current[date];
    const rows = reconRows(r, kvRef.current[KEYS.noModel], o, res0);
    const idle = rows.filter((x) => x.idle).length, miss = rows.filter((x) => x.missing);
    if (!idle && !miss.length) return "";
    if (!o) return `\n全部0の台が${idle}台あります。今は「終日稼働なし（0）」として数えます。同じ日の民レポを入れると、民レポでは動いていた台だけ自動で「データ欠け」に切り替わります。`;
    let t = idle ? `\n全部0の台のうち${idle}台は、民レポと合うので「終日稼働なし（0）」として数えます。` : "";
    if (miss.length) {
      const byModel = {};
      miss.forEach((x) => { byModel[x.m] = (byModel[x.m] || 0) + 1; });
      t += `\n⚠ 民レポでは動いているのにアナスロが全部0の台が${miss.length}台あります（アナスロのデータ欠け）。この台は学習に使いません。必要なら③個別台データで埋められます。\n　${Object.entries(byModel).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m}（${n}台）`).join("、")}`;
    }
    return t;
  }
  // 保存した直後に、同じ日の民レポ／アナスロとずれていないかを確認する（ref から最新を読む）
  function driftWarning(date) {
    const o = ovrRef.current[date];
    const r = rawRef.current[date];
    if (!o || !r) return null;
    const res0 = makeResolver(kvRef.current[KEYS.aliases]);
    const rows = reconRows(r, kvRef.current[KEYS.noModel], o, res0);
    if (!rows.length) return null;
    const c = compareMinrepoAnaslo(o, rows, res0);
    const level = driftLevel(c);
    if (level === "ok" || level === "unknown") return null;
    let better = null;
    Object.keys(ovrRef.current).forEach((od) => {
      if (od === date || od < addDays(date, -7) || od > addDays(date, 7)) return;
      const c2 = compareMinrepoAnaslo(ovrRef.current[od], rows, res0);
      if (c2.err !== null && c2.matched >= 20 && c2.err <= DRIFT_OK && (!better || c2.err < better.err)) better = { date: od, err: c2.err };
    });
    return `\n⚠ ${date} の民レポとアナスロがずれています（1台あたり平均${Math.round(c.err).toLocaleString()}枚・総差枚 民レポ${fmtSigned(c.mTotal)}／アナスロ${fmtSigned(c.aTotal)}）。どちらかの日付を間違えていないか確認してください。${better ? `\n→ このアナスロは ${better.date} の民レポとぴったり合います。` : ""}`;
  }

  function reconcileSummary(rec) {
    const parts = [];
    if (rec.notSameDay) parts.push("民レポとアナスロが同じ日のデータか確認できなかったので、機種名の自動登録はしていません。");
    if (rec.varietyAliases.length) parts.push(`バラエティ台の名前違い${rec.varietyAliases.length}件を台番号で自動照合しました。`);
    if (rec.varietyNoMaps && rec.varietyNoMaps.length) parts.push(`民レポでバラエティ（別機種の1台）として載っている台番号${rec.varietyNoMaps.map((v) => v.no).join("・")}を、台番号で振り分けるように登録しました。`);
    if (rec.suggestions.length) parts.push(`名前が違う機種の候補が${rec.suggestions.length}件あります →「機種名の照合」で確認してください。`);
    if (rec.countMismatch.length) parts.push(`台数が合わない機種：${rec.countMismatch.map((x) => `${x.name}（民レポ${x.mCount}/アナスロ${x.aCount}）`).join("、")}`);
    return parts.length ? `\n${parts.join("\n")}` : "\n民レポとアナスロの機種はすべて一致しました。";
  }

  // 店休日を選んでいる時は入力できない（v0.3.7）
  const closedNotice = (d) => (closedSet.has(d) ? <div style={{ fontSize: 12, color: "#e5697a", fontWeight: 700, marginBottom: 8 }}>🚫 {d} は店休日です。入力できません（日付を変えてください）。</div> : null);
  const lockedArea = (d) => (closedSet.has(d) ? { opacity: 0.35, pointerEvents: "none", background: "#0b0e13" } : {});

  // ---- 登録済み日付の削除（取り消し可）----
  async function deleteDate(kind, date) {
    const ref = kind === "raw" ? rawRef : ovrRef;
    const prev = ref.current[date];
    const res = await writeWeekly(kind, date, null);
    if (!res.ok) { setNotice({ type: "error", msg: `削除に失敗しました：${res.error}` }); return; }
    pushUndo({ label: `${kind === "raw" ? "アナスロ" : "民レポ"} ${date} を削除`, kind, date, prev });
    setNotice({ type: "ok", msg: `${kind === "raw" ? "アナスロ" : "民レポ"} ${date} を削除しました。` });
  }
  async function restoreUndo(e) {
    let ok;
    if (e.kind === "kv") ok = (await commitKV(e.key, () => e.prev)).ok;
    else ok = (await writeWeekly(e.kind, e.date, e.prev)).ok;
    if (ok) {
      await commitKV(KEYS.undo, (prev) => prev.filter((x) => x.id !== e.id));
      setNotice({ type: "ok", msg: `「${e.label}」を元に戻しました。` });
    }
  }

  // ---- イベント・店休日 ----
  const [evDate, setEvDate] = useState(addDays(todayStr(), 1));
  const [evName, setEvName] = useState("");
  const [evStatus, setEvStatus] = useState(null);
  const [tierName, setTierName] = useState("");
  const [closedDate, setClosedDate] = useState(todayStr());
  const [evTargets, setEvTargets] = useState([]); // 登録フォームで一緒に登録する「その日の対象機種」
  const [editTarget, setEditTarget] = useState(null); // { date, name } 一覧から対象機種を編集中
  const [fixedEvName, setFixedEvName] = useState("");
  const addUniqueName = (list, n) => (list.some((x) => resolve(x) === resolve(n)) ? list : [...list, n]);

  async function setDateTargets(date, E, updater) {
    return commitKV(KEYS.dateEventTargets, (prev) => {
      const day = { ...((prev || {})[date] || {}) };
      const list = updater(day[E] || []);
      if (list.length) day[E] = list; else delete day[E];
      const next = { ...(prev || {}) };
      if (Object.keys(day).length) next[date] = day; else delete next[date];
      return next;
    });
  }
  async function setFixedTargets(E, updater) {
    return commitKV(KEYS.eventTargets, (prev) => {
      const next = { ...(prev || {}) };
      const list = updater(next[E] || []);
      if (list.length) next[E] = list; else delete next[E];
      return next;
    });
  }

  async function addEvent() {
    const name = evName.trim();
    if (!evDate || !name) { setEvStatus({ type: "error", msg: "日付とイベント名を入力してください。" }); return; }
    const cur = splitNames(kvRef.current[KEYS.dateEvent][evDate]);
    const exists = cur.includes(name);
    if (exists && !evTargets.length) { setEvStatus({ type: "error", msg: "すでに登録されています（対象機種を足す時は、機種を入れてから登録を押してください）。" }); return; }
    if (!exists) {
      const r = await commitKV(KEYS.dateEvent, (prev) => ({ ...prev, [evDate]: joinNames([...cur, name]) }));
      if (!r.ok) { setEvStatus({ type: "error", msg: `保存に失敗しました：${r.error}` }); return; }
      if (!kvRef.current[KEYS.eventNames].includes(name)) await commitKV(KEYS.eventNames, (prev) => [...prev, name]);
    }
    if (evTargets.length) {
      const r2 = await setDateTargets(evDate, name, (list) => evTargets.reduce(addUniqueName, list));
      if (!r2.ok) { setEvStatus({ type: "error", msg: `対象機種の保存に失敗しました：${r2.error}` }); return; }
    }
    const fixed = (kvRef.current[KEYS.eventTargets][name] || []).length;
    setEvStatus({ type: "ok", msg: `${evDate} に「${name}」を${exists ? "更新" : "登録"}しました${evTargets.length ? `（その日の対象機種${evTargets.length}機種）` : ""}${fixed ? `。いつもの対象機種${fixed}機種も自動で対象になります` : ""}。` });
    setEvName("");
    setEvTargets([]);
    setEvDate(addDays(evDate, 1));
  }
  async function removeEvent(date, name) {
    const prevMap = kvRef.current[KEYS.dateEvent];
    const rest = splitNames(prevMap[date]).filter((n) => n !== name);
    const r = await commitKV(KEYS.dateEvent, (prev) => {
      const next = { ...prev };
      if (rest.length) next[date] = joinNames(rest); else delete next[date];
      return next;
    });
    if (r.ok) pushUndo({ label: `イベント ${date}「${name}」を削除`, kind: "kv", key: KEYS.dateEvent, prev: prevMap });
  }
  async function addTier(key) {
    const name = tierName.trim();
    if (!name) return;
    await commitKV(key, (prev) => [...prev.filter((s) => s.name !== name), { name }]);
    if (!kvRef.current[KEYS.eventNames].includes(name)) await commitKV(KEYS.eventNames, (prev) => [...prev, name]);
    setTierName("");
  }
  async function removeTier(key, name) {
    const prev = kvRef.current[key];
    const r = await commitKV(key, (p) => p.filter((s) => s.name !== name));
    if (r.ok) pushUndo({ label: `${key === KEYS.strong ? "強い" : "準"}イベント「${name}」を削除`, kind: "kv", key, prev });
  }
  async function addClosed() {
    if (!closedDate || closedSet.has(closedDate)) return;
    const r = await commitKV(KEYS.closed, (prev) => [...prev, { date: closedDate }]);
    if (r.ok) setClosedDate(addDays(closedDate, 1));
  }
  // ---- データなしの日（v0.3.5）----
  const [noDataFrom, setNoDataFrom] = useState("");
  const [noDataTo, setNoDataTo] = useState("");
  const [noDataStatus, setNoDataStatus] = useState(null);
  async function addNoData() {
    const from = noDataFrom, to = noDataTo && noDataTo >= noDataFrom ? noDataTo : noDataFrom;
    if (!from) { setNoDataStatus({ type: "error", msg: "日付を選んでください。" }); return; }
    const add = [], skipped = [];
    for (let x = from, i = 0; x <= to && i < 62; x = addDays(x, 1), i++) {
      if (noDataSet.has(x)) continue;
      if (closedSet.has(x)) { skipped.push(`${md(x)}（店休日）`); continue; }
      if (rawRef.current[x]) { skipped.push(`${md(x)}（アナスロあり）`); continue; }
      add.push({ date: x });
    }
    if (!add.length) { setNoDataStatus({ type: "error", msg: `登録できる日がありません。${skipped.join("、")}` }); return; }
    const r = await commitKV(KEYS.noData, (prev) => [...(prev || []), ...add]);
    if (!r.ok) { setNoDataStatus({ type: "error", msg: `保存に失敗しました：${r.error}` }); return; }
    setNoDataStatus({ type: "ok", msg: `${add.map((x) => md(x.date)).join("・")} をデータなしの日として登録しました。${skipped.length ? `（${skipped.join("、")}は登録していません）` : ""}` });
    setNoDataFrom(""); setNoDataTo("");
  }
  async function removeNoData(date) {
    const prev = kvRef.current[KEYS.noData];
    const r = await commitKV(KEYS.noData, (p) => (p || []).filter((c) => c.date !== date));
    if (r.ok) pushUndo({ label: `データなしの日 ${date} を解除`, kind: "kv", key: KEYS.noData, prev });
  }
  // データを保存できた日にデータなしの印が付いていたら、自動で外す（あとからデータが復旧した場合）
  async function clearNoDataOn(date) {
    if (!(kvRef.current[KEYS.noData] || []).some((c) => c.date === date)) return "";
    const r = await commitKV(KEYS.noData, (p) => (p || []).filter((c) => c.date !== date));
    return r.ok ? `\n${date} はデータなしの日として登録されていたので、印を外しました。` : "";
  }
  async function removeClosed(date) {
    const prev = kvRef.current[KEYS.closed];
    const r = await commitKV(KEYS.closed, (p) => p.filter((c) => c.date !== date));
    if (r.ok) pushUndo({ label: `店休日 ${date} を削除`, kind: "kv", key: KEYS.closed, prev });
  }

  // ---- ページ ----
  async function addPage() {
    const id = `page-${Date.now()}`;
    const r = await commitKV(KEYS.pages, (prev) => [...prev, { id, name: "", officialName: "" }]);
    if (r.ok) { setActivePageId(id); setViewMode("page"); }
  }
  async function updatePage(id, patch) {
    await commitKV(KEYS.pages, (prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }
  // v0.4.14：ページ（タブ）の並び順を変える。dir＝-1で左（上）へ、+1で右（下）へ
  async function movePage(id, dir) {
    await commitKV(KEYS.pages, (prev) => {
      const i = prev.findIndex((p) => p.id === id); const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev]; [next[i], next[j]] = [next[j], next[i]]; return next;
    });
  }
  async function deletePage(id) {
    const prev = kvRef.current[KEYS.pages];
    const r = await commitKV(KEYS.pages, (p) => p.filter((x) => x.id !== id));
    if (r.ok) {
      pushUndo({ label: `ページ「${(prev.find((p) => p.id === id) || {}).name || "無題"}」を削除`, kind: "kv", key: KEYS.pages, prev });
      const rest = prev.filter((x) => x.id !== id);
      setActivePageId(rest.length ? rest[0].id : null);
      if (!rest.length) setViewMode("common");
    }
  }

  // ---- エクスポート / インポート（指示書 §6-8 のキー＋本店で追加したキー）----
  function buildPageHistories() {
    const out = {};
    pages.forEach((p) => {
      const keys = new Set(splitNames(p.officialName).map(resolve));
      out[p.id] = allDays.map((d) => ({
        date: d.date,
        event: dateEvent[d.date] || "",
        machines: d.rows.filter((r) => keys.has(resolve(r.em))).map((r) => ({ no: r.no, modelName: r.em, sada: r.s, gsu: r.g, bb: r.bb, rb: r.rb, source: r.src === "m" ? "minrepo" : "anaslo" })),
      })).filter((h) => h.machines.length);
    });
    return out;
  }
  function handleExport() {
    const obj = {
      exportedAt: new Date().toISOString(),
      app: "tamaya-honten-tracker",
      appVersion: APP_VERSION,
      pages,
      pageHistories: buildPageHistories(),
      pageRecommends: {},
      overallRecommends: {},
      dateEventMap: dateEvent,
      strongEvents: kv[KEYS.strong],
      semiEvents: kv[KEYS.semi],
      closedDays: kv[KEYS.closed],
      noDataDays: kv[KEYS.noData] || [],
      overallSummaries: ovrDates.map((d) => ({ date: d, event: dateEvent[d] || "", ...ovr[d] })),
      eventNames: kv[KEYS.eventNames],
      rawFullTable: raw,
      rawFullTableFormat: "packed-v1",
      modelAliases: aliases,
      noModelMap: noModel,
      modelGTypes: gtypes,
      eventTargets,
      dateEventTargets,
      weekRecommends: kv[KEYS.weekRec] || {},
    };
    const blob = new Blob([JSON.stringify(obj)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tamaya-honten-export-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  const [importStatus, setImportStatus] = useState(null);
  async function handleImport(file) {
    if (!file) return;
    try {
      const obj = JSON.parse(await file.text());
      if (obj.app !== "tamaya-honten-tracker") {
        if (!window.confirm("玉屋本店アプリのエクスポートではないようです。それでも取り込みますか？")) return;
      }
      if (!window.confirm("取り込むと、同じ日付・同じ設定は上書きされます。続けますか？")) return;
      setImportStatus({ type: "warn", msg: "取り込み中..." });
      const kvPairs = [
        [KEYS.pages, obj.pages], [KEYS.eventNames, obj.eventNames], [KEYS.strong, obj.strongEvents], [KEYS.semi, obj.semiEvents],
        [KEYS.closed, obj.closedDays], [KEYS.noData, obj.noDataDays], [KEYS.dateEvent, obj.dateEventMap], [KEYS.aliases, obj.modelAliases], [KEYS.noModel, obj.noModelMap], [KEYS.gtype, obj.modelGTypes],
        [KEYS.eventTargets, obj.eventTargets], [KEYS.dateEventTargets, obj.dateEventTargets], [KEYS.weekRec, obj.weekRecommends],
      ];
      for (const [k, v] of kvPairs) if (v !== undefined) { const r = await commitKV(k, () => v); if (!r.ok) throw new Error(r.error); }
      if (obj.rawFullTable && obj.rawFullTableFormat === "packed-v1") await bulkWriteWeekly("raw", obj.rawFullTable);
      if (Array.isArray(obj.overallSummaries)) {
        const o = {};
        obj.overallSummaries.forEach((s) => { o[s.date] = { modelRows: s.modelRows || [], digitRows: s.digitRows || [] }; });
        await bulkWriteWeekly("ovr", o);
      }
      if (obj.pages && obj.pages.length) setActivePageId(obj.pages[0].id);
      setImportStatus({ type: "ok", msg: "取り込みが完了しました。" });
    } catch (e) {
      setImportStatus({ type: "error", msg: `取り込みに失敗しました：${errMsg(e)}` });
    }
  }

  // ---- 機種名の照合（画面表示用）----
  const bothDates = useMemo(() => ovrDates.filter((d) => raw[d]), [ovrDates, raw]);
  // ---- 怪しい別名・台番号の対応（名前が似ていない）v0.3.4 ----
  const suspiciousAliases = useMemo(() => Object.entries(aliases).filter(([k, v]) => !namesSimilar(k, v)).map(([k]) => k), [aliases]);
  // 台番号の対応は「名前が似ていない」か「登録した日のアナスロ（数字のある行）で、その台番号がその名前だったと確認できない」ものを怪しいとする
  const suspiciousNoMaps = useMemo(() => Object.entries(noModel).filter(([no, v]) => {
    if (!v || !v.anasloName) return false;
    if (!namesSimilar(v.anasloName, v.model)) return true;
    const day = v.since && raw[v.since];
    if (!day) return true;
    const a = unpackDay(day).find((x) => x.no === Number(no) && x.src !== "m" && !isBlankRow(x));
    return !a || normalizeModelName(a.m) !== normalizeModelName(v.anasloName);
  }).map(([no]) => no), [noModel, raw]);
  // G数の種類（通常時／総回転数）を、民レポとアナスロが同じ日と確認できた日だけから作り直す
  async function rebuildGtypes() {
    const res0 = makeResolver(kvRef.current[KEYS.aliases]);
    const next = {};
    Object.keys(ovrRef.current).sort().forEach((d) => {
      const r = rawRef.current[d];
      if (!r) return;
      const rows = reconRows(r, kvRef.current[KEYS.noModel], ovrRef.current[d], res0);
      if (!rows.length || driftLevel(compareMinrepoAnaslo(ovrRef.current[d], rows, res0)) !== "ok") return;
      reconcileSameDay(ovrRef.current[d], rows, res0).gtypes.forEach((g) => {
        const t = gtypeFromRatio(g.ratio);
        if (!t) return;
        const k = res0(g.name);
        const e = next[k] || (next[k] = { normal: 0, total: 0, dates: [] });
        e[t] += 1;
        e.dates = [...e.dates, d].slice(-60);
        e.lastRatio = Math.round(g.ratio * 1000) / 1000;
        e.lastDate = d;
      });
    });
    return commitKV(KEYS.gtype, () => next);
  }
  async function removeSuspicious() {
    const prevA = kvRef.current[KEYS.aliases], prevN = kvRef.current[KEYS.noModel];
    const r1 = await commitKV(KEYS.aliases, (p) => { const n = { ...p }; suspiciousAliases.forEach((k) => delete n[k]); return n; });
    const r2 = await commitKV(KEYS.noModel, (p) => { const n = { ...p }; suspiciousNoMaps.forEach((k) => delete n[k]); return n; });
    if (r1.ok) pushUndo({ label: `怪しい別名${suspiciousAliases.length}件を削除`, kind: "kv", key: KEYS.aliases, prev: prevA });
    if (r2.ok && suspiciousNoMaps.length) pushUndo({ label: `怪しい台番号の対応${suspiciousNoMaps.length}件を削除`, kind: "kv", key: KEYS.noModel, prev: prevN });
    const prevG = kvRef.current[KEYS.gtype];
    const r3 = await rebuildGtypes();
    if (r3.ok) pushUndo({ label: "G数の種類を作り直し", kind: "kv", key: KEYS.gtype, prev: prevG });
    if (r1.ok && r2.ok) setNotice({ type: "ok", msg: `怪しい別名${suspiciousAliases.length}件・台番号の対応${suspiciousNoMaps.length}件を削除し、G数の種類を確認できた日だけから作り直しました（右下の操作履歴から元に戻せます）。` });
  }
  // ---- 民レポとアナスロのずれチェック（v0.3.2）----
  const anasloRowsOf = useCallback((d) => (raw[d] ? reconRows(raw[d], noModel, ovr[d], resolve) : []), [raw, noModel, ovr, resolve]);
  const driftChecks = useMemo(() => {
    if (viewMode !== "common" || !unlocked) return null;
    const out = {};
    bothDates.forEach((d) => {
      const rows = anasloRowsOf(d);
      if (!rows.length) return;
      const c = compareMinrepoAnaslo(ovr[d], rows, resolve);
      const level = driftLevel(c);
      let better = null;
      if (level === "warn" || level === "bad") {
        // 前後7日の民レポのうち、このアナスロとぴったり合う日を探す
        ovrDates.forEach((od) => {
          if (od === d || od < addDays(d, -7) || od > addDays(d, 7)) return;
          const c2 = compareMinrepoAnaslo(ovr[od], rows, resolve);
          if (c2.err !== null && c2.matched >= 20 && c2.err <= DRIFT_OK && (!better || c2.err < better.err)) better = { date: od, err: c2.err };
        });
      }
      out[d] = { ...c, level, better };
    });
    return out;
  }, [viewMode, unlocked, bothDates, anasloRowsOf, ovr, ovrDates, resolve]);
  // ---- 台数が合わない日の履歴（全期間・v0.3.3）----
  const countHistory = useMemo(() => {
    if (viewMode !== "common" || !unlocked) return null;
    const byKey = new Map();
    let prevNos = new Map();
    bothDates.forEach((d) => {
      const rec = reconcileSameDay(ovr[d], anasloRowsOf(d), resolve);
      const mis = new Map(rec.countMismatch.map((x) => [x.key, x]));
      const curNos = new Map(rec.matched.map((x) => [x.key, x.nos]));
      mis.forEach((x, k) => {
        if (!byKey.has(k)) byKey.set(k, { key: k, name: x.name, days: [], comboWith: null });
        const h = byKey.get(k);
        const before = prevNos.get(k);
        const added = before ? x.nos.filter((n) => !before.includes(n)) : [];
        const removed = before ? before.filter((n) => !x.nos.includes(n)) : [];
        h.days.push({ date: d, mCount: x.mCount, aCount: x.aCount, added, removed, nos: x.nos });
        if (x.comboWith) h.comboWith = x.comboWith;
      });
      // 一致した日も「区切り」として記録（期間をまたいでくっつけないため）
      byKey.forEach((h, k) => { if (!mis.has(k) && curNos.has(k)) h.days.push({ date: d, ok: true }); });
      prevNos = curNos;
    });
    // 同じ台数の連続した日を1つの期間にまとめる
    return [...byKey.values()].map((h) => {
      const runs = [];
      h.days.forEach((x) => {
        const last = runs[runs.length - 1];
        if (last && !x.ok && !last.ok && last.mCount === x.mCount && last.aCount === x.aCount && !x.added.length && !x.removed.length) { last.to = x.date; last.n += 1; return; }
        if (last && x.ok && last.ok) { last.to = x.date; last.n += 1; return; }
        runs.push({ ...x, from: x.date, to: x.date, n: 1 });
      });
      const bad = h.days.filter((x) => !x.ok);
      return { ...h, runs, badDays: bad.length, first: bad[0].date, last: bad[bad.length - 1].date };
    }).sort((a, b) => b.last.localeCompare(a.last) || b.badDays - a.badDays);
  }, [viewMode, unlocked, bothDates, ovr, anasloRowsOf, resolve]);
  const driftProblems = useMemo(() => (driftChecks ? Object.entries(driftChecks).filter(([, c]) => c.level === "warn" || c.level === "bad").sort((a, b) => b[0].localeCompare(a[0])) : []), [driftChecks]);
  const onlyOneSide = useMemo(() => {
    const all = new Set([...ovrDates, ...rawDates]);
    return [...all].filter((d) => !noDataSet.has(d) && !(ovr[d] && raw[d] && unpackDay(raw[d]).some((x) => x.src !== "m"))).sort().reverse();
  }, [ovrDates, rawDates, ovr, raw, noDataSet]);
  const [recDate, setRecDate] = useState("");
  const recDateEff = recDate && bothDates.includes(recDate) ? recDate : bothDates[bothDates.length - 1] || "";
  const recResult = useMemo(() => {
    if (!recDateEff || viewMode !== "common" || !unlocked) return null;
    const rows = reconRows(raw[recDateEff], noModel, ovr[recDateEff], resolve);
    return reconcileSameDay(ovr[recDateEff], rows, resolve);
  }, [recDateEff, viewMode, unlocked, raw, ovr, noModel, resolve]);
  async function acceptAlias(anasloName, minrepoName) {
    await commitKV(KEYS.aliases, (prev) => ({ ...prev, [normalizeModelName(anasloName)]: minrepoName }));
    if (recDateEff) await autoReconcile(recDateEff);
  }

  function handleUnlock() {
    if (pin.trim() === UNLOCK_PIN) { setUnlocked(true); setPin(""); setPinError(false); }
    else setPinError(true);
  }

  // =========================================================================
  // 機種ページ：エンジン（そのページを開いている時だけ計算）
  // =========================================================================
  // v0.4.11：ページの台データ（機種ページの表示と、全ページのランク書き出しで共用）
  const pageDaysOf = useCallback((page) => {
    const keys = new Set(splitNames(page && page.officialName).map(resolve));
    if (!keys.size) return [];
    return allDays.map((d) => ({
      date: d.date,
      machines: d.rows.filter((r) => keys.has(resolve(r.em))).map((r) => {
        const mk = resolve(r.em);
        return { key: `${r.no}|${mk}`, no: r.no, model: displayNameOf[mk] || r.em, modelKey: mk, g: r.g, s: r.s, bb: r.bb, rb: r.rb, src: r.src };
      }),
    })).filter((d) => d.machines.length);
  }, [allDays, resolve, displayNameOf]);
  const currentPage = pages.find((p) => p.id === activePageId) || null;
  const pageNameKeys = useMemo(() => new Set(splitNames(currentPage && currentPage.officialName).map(resolve)), [currentPage, resolve]);
  const pageDays = useMemo(() => {
    if (viewMode !== "page" || !currentPage || !pageNameKeys.size) return [];
    return pageDaysOf(currentPage);
  }, [viewMode, currentPage, pageNameKeys, pageDaysOf]);
  // 見通しは予想日ごとに1回だけ計算（ページをまたいで使い回す）
  const outlookCache = useMemo(() => new Map(), [ovr, eventsOn, isTargetOn, resolve, weekPlay, weekRecMap, isStrong]);
  const runEngine = useCallback((pageDays) => {
    if (!pageDays.length) return null;
    const ctx = buildSymbolContext(pageDays, { profileOf: (mk) => profileByKey[mk] || null, gtypeOf, eventsOn, isStrong, isSemi, targetsOn, noDataSet, closedSet, storeLevel: storeLevelFn, weekPlay: weekPlay.level, weekRec: weekRecFn });
    const learned = learnSymbolPatternWeights(ctx);
    const pick = scoreSymbolPickupToday(ctx, learned, closedSet, skipTargetSet);
    // v0.4.6：予想勝率（機種の見通し＋台の点数）でランク付け
    let ol = null;
    try { if (pick.target) { if (!outlookCache.has(pick.target)) outlookCache.set(pick.target, buildOutlook({ ovr, target: pick.target, eventsOn, isTargetOn, resolve, weekPlay, weekRecMap, isStrong })); ol = outlookCache.get(pick.target); } } catch (e) { ol = null; }
    const estOf = new Map(ol ? ol.models.map((x) => [x.key, x]) : []);
    const ssInfo = pick.target ? ssConditionsFor({ ovr, target: pick.target, eventsOn, resolve }) : null;
    const strongT = pick.target ? isStrong(pick.target) : false, wdT = pick.target ? weekdayOf(pick.target) : null;
    pick.list.forEach((it) => {
      const mk = ctx.machines.get(it.key) ? ctx.machines.get(it.key).modelKey : null;
      const o = mk ? estOf.get(mk) : null;
      it.ptGrade = it.grade;
      const sa = slotAdjOf(it, { strongT, wdT }); it.slotAdj = sa.adj; it.slotWhy = sa.why;
      if (o) { it.modelEst = o.est; it.pred = Math.max(0.05, Math.min(AT5_RE.test(it.model || "") ? AT5_CAP : 0.9, o.est + sa.adj + PRED_PTS_WEIGHT * it.points)); it.grade = predToGrade(it.pred); } else { it.modelEst = null; it.pred = null; }
      const ss = ssInfo ? ssInfo.reasonOf(mk, it.model) : null;
      if (ss) { it.grade = "SS"; it.ssReason = ss; }
    });
    // v0.4.21：並び順は SS → 機種の見通し → 同じ機種の中では予想勝率（台の補正込み）→ SAO2は前5日の真ん中寄り／ほかは前3日の凹み順
    const midDist = (x) => (x.rk_s5 === undefined ? 9 : Math.abs(x.rk_s5 - 0.5));
    const tierRank = (x) => (x.seat && x.seat.tier === "super" ? -1 : x.seat && x.seat.tier === "star" ? 0 : x.seat && x.seat.tier === "back" ? 2 : 1);
    pick.list.sort((a, b) => ((b.grade === "SS") - (a.grade === "SS")) || ((b.modelEst ?? b.pred ?? -1) - (a.modelEst ?? a.pred ?? -1)) || (tierRank(a) - tierRank(b)) || ((b.pred ?? -1) - (a.pred ?? -1)) || (a.sao && b.sao ? midDist(a) - midDist(b) : ((a.s3 ?? 1e9) - (b.s3 ?? 1e9))) || b.points - a.points || a.no - b.no);
    // v0.4.17：SAO2の🔍（前回の強い日の上位台）は、10/27以降の強い日9回で再現しなかったので外した（12/14解析）
    return { ctx, learned, pick };
  }, [outlookCache, profileByKey, gtypeOf, eventsOn, isStrong, isSemi, targetsOn, closedSet, noDataSet, skipTargetSet, storeLevelFn, weekPlay, weekRecFn, ovr, isTargetOn, resolve, weekRecMap]);
  const engine = useMemo(() => runEngine(pageDays), [pageDays, runEngine]);
  const [outlookDate, setOutlookDate] = useState("");
  const defaultOutlookDate = useMemo(() => (ovrDates.length ? nextOpenDate(ovrDates[ovrDates.length - 1], closedSet, noDataSet) : todayStr()), [ovrDates, closedSet, noDataSet]);
  const effOutlookDate = outlookDate || defaultOutlookDate;
  // v0.4.16：新台開放の台番（予想日ごとに計算して使い回す）
  const newMachineCache = useMemo(() => new Map(), [allDays, eventsOn]);
  const newMachineFor = useCallback((t) => {
    if (!t || !allDays.length) return null;
    if (!newMachineCache.has(t)) { let r = null; try { r = findNewMachineSlots({ days: allDays, target: t, eventsOn }); } catch (e) { r = null; } newMachineCache.set(t, r); }
    return newMachineCache.get(t);
  }, [newMachineCache, allDays, eventsOn]);
  const newMachineNow = useMemo(() => newMachineFor(defaultOutlookDate), [newMachineFor, defaultOutlookDate]);
  const newMachineOutlook = useMemo(() => (viewMode === "overall" ? newMachineFor(effOutlookDate) : null), [viewMode, newMachineFor, effOutlookDate]);
  // v0.4.11：全ページのランクを書き出す（スプレッドシートの配置図に色をつける用）
  const [rankExport, setRankExport] = useState(null);
  const [rankCopyMsg, setRankCopyMsg] = useState("");
  const [rankBusy, setRankBusy] = useState(false);
  const buildRankExport = useCallback(() => {
    const seen = new Map(); let target = "";
    pages.forEach((pg) => {
      let eng = null; try { eng = runEngine(pageDaysOf(pg)); } catch (e) { eng = null; }
      if (!eng || !eng.pick) return;
      if (eng.pick.target) target = target && target > eng.pick.target ? target : eng.pick.target;
      eng.pick.list.forEach((it) => { if (!it.grade || seen.has(it.no)) return; seen.set(it.no, { no: it.no, grade: it.grade, pred: it.pred, model: (eng.ctx.machines.get(it.key) || {}).model || pg.name, page: pg.name, aim: it.seat && it.seat.tier !== "mid" ? it.seat.label : "" }); });
    });
    // v0.4.16：新台開放の日は、新台の台番を S（v0.4.21からSS）・70%・「🆕新台」で入れる（重なったら新台を優先）
    let nmInfo = null;
    const nmT = [target, defaultOutlookDate].find((t) => { const r = newMachineFor(t); return r && r.status === "open"; });
    if (nmT) {
      const nm = newMachineFor(nmT);
      nm.slots.forEach((no) => seen.set(no, { no, grade: "SS", pred: NEW_MACHINE_RATE, model: "🆕新台", page: "新台" }));
      nmInfo = { date: nmT, n: nm.slots.length };
    }
    const rows = [...seen.values()].sort((a, b) => a.no - b.no);
    const count = {}; rows.forEach((r) => { count[r.grade] = (count[r.grade] || 0) + 1; });
    const text = [["台番", "ランク", "予想勝率", "機種", "狙い", `予想日 ${target}`].join("\t"), ...rows.map((r) => [r.no, r.grade, r.pred === null || r.pred === undefined ? "" : `${Math.round(r.pred * 100)}%`, r.model, r.aim || "", ""].join("\t"))].join("\n");
    setRankExport({ text, target, n: rows.length, count, pages: pages.length, nmInfo });
    setRankCopyMsg("");
    setRankBusy(false);
  }, [pages, runEngine, pageDaysOf, newMachineFor, defaultOutlookDate]);
  const copyText = useCallback(async (t, label) => {
    try { await navigator.clipboard.writeText(t); setRankCopyMsg(`${label}をコピーしました`); }
    catch (e) { setRankCopyMsg("コピーできませんでした。下の欄を長押しして全選択→コピーしてください"); }
  }, []);

  const isMultiModel = useMemo(() => new Set(pageDays.flatMap((d) => d.machines.map((m) => m.modelKey))).size > 1, [pageDays]);
  const machineLabel = (m) => (isMultiModel ? `${m.model} ${m.no}番` : `${m.no}番`);

  // ページ内の表示設定（v0.3.0：プラザ2の機種ページと同じ構成）
  const [showPast, setShowPast] = useState(false);
  const [gridEventFilter, setGridEventFilter] = useState([]); // イベント複数選択（マトリクス表の絞り込み）
  const [range, setRange] = useState(30);
  const [useCustomRange, setUseCustomRange] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [selected, setSelected] = useState([]);
  const [viewDate, setViewDate] = useState("");
  const [viewWindow, setViewWindow] = useState(7);
  const [luckyDigit, setLuckyDigit] = useState(null);
  const [analysisWindow, setAnalysisWindow] = useState(10);
  const [expandedPick, setExpandedPick] = useState({});
  const [dateListOpen, setDateListOpen] = useState(false);
  const [confirmDeleteDate, setConfirmDeleteDate] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pageStatus, setPageStatus] = useState(null);
  useEffect(() => {
    setSelected([]); setViewDate(""); setExpandedPick({}); setShowPast(false); setGridEventFilter([]);
    setUseCustomRange(false); setLuckyDigit(null); setConfirmDeleteDate(null); setConfirmReset(false); setPageStatus(null);
  }, [activePageId]);

  const pageDates = engine ? engine.ctx.dates : EMPTY;
  const lastPageDi = pageDates.length - 1;
  const lastPageDate = pageDates.length ? pageDates[lastPageDi] : "";
  // 台 key → (日付 → 記録)
  const recIndex = useMemo(() => {
    const idx = new Map();
    if (engine) engine.ctx.machines.forEach((m) => idx.set(m.key, new Map(m.recs.map((r) => [r.date, r]))));
    return idx;
  }, [engine]);
  const recOf = useCallback((key, date) => { const mm = recIndex.get(key); return mm ? mm.get(date) || null : null; }, [recIndex]);
  const recAt = useCallback((m, date) => recOf(m.key, date), [recOf]);
  // 日付ごとの☆〇の数（判定不可の－は数えない）
  const goodCountByDate = useMemo(() => {
    const out = {};
    if (engine) engine.ctx.machines.forEach((m) => m.recs.forEach((r) => {
      if (r.sym === "－") return;
      const c = out[r.date] || (out[r.date] = { good: 0, n: 0 });
      c.n += 1;
      if (GOOD_SYMBOLS.has(r.sym)) c.good += 1;
    }));
    return out;
  }, [engine]);
  const sortMachines = (arr) => arr.sort((a, b) => a.no - b.no || a.model.localeCompare(b.model));
  const activeMachines = useMemo(() => (engine ? sortMachines([...engine.ctx.machines.values()].filter((m) => m.recs.length && m.recs[m.recs.length - 1].di === lastPageDi)) : EMPTY), [engine, lastPageDi]);
  const allMachines = useMemo(() => (engine ? sortMachines([...engine.ctx.machines.values()]) : EMPTY), [engine]);
  const pageMachines = showPast ? allMachines : activeMachines; // 「表示する台番」の候補・マトリクス表の行
  const machineByKey = useMemo(() => new Map(allMachines.map((m) => [m.key, m])), [allMachines]);
  // 最初の6台を選ぶのはページを開いた時の1回だけ（全解除した後に勝手に選び直さない）
  const autoSelectedFor = useRef(null);
  useEffect(() => {
    if (autoSelectedFor.current === activePageId || !activeMachines.length) return;
    autoSelectedFor.current = activePageId;
    setSelected(activeMachines.slice(0, 6).map((m) => m.key));
  }, [activeMachines, activePageId]);
  const effViewDate = viewDate || lastPageDate;

  // マトリクス表の日付（イベント複数選択で絞り込み。未選択なら直近30日）新しい日が左
  const gridDates = useMemo(() => {
    let ds;
    if (gridEventFilter.length) {
      ds = pageDates.filter((d) => {
        const names = eventsOn(d);
        if (!names.length) return gridEventFilter.includes(NO_EVENT_LABEL);
        return names.some((n) => gridEventFilter.includes(n));
      });
    } else ds = pageDates.slice(-30);
    return [...ds].reverse();
  }, [pageDates, gridEventFilter, eventsOn]);

  // グラフの日付軸（データのある日＋その間の店休日）
  const timelineDates = useMemo(() => {
    if (!pageDates.length) return EMPTY;
    const first = pageDates[0], last = pageDates[lastPageDi];
    const set = new Set(pageDates);
    closedSet.forEach((d) => { if (d >= first && d <= last) set.add(d); });
    noDataSet.forEach((d) => { if (d >= first && d <= last) set.add(d); });
    return [...set].sort();
  }, [pageDates, lastPageDi, closedSet, noDataSet]);
  const visibleDates = useMemo(() => {
    if (useCustomRange && customStart && customEnd) return timelineDates.filter((d) => d >= customStart && d <= customEnd);
    if (range === "all") return timelineDates;
    // 「○日足」はデータのある日で数える（店休日は数に入れない）
    const dataDays = timelineDates.filter((d) => !closedSet.has(d) && !noDataSet.has(d));
    const start = dataDays.length > range ? dataDays[dataDays.length - range] : dataDays[0];
    return timelineDates.filter((d) => d >= start);
  }, [timelineDates, range, useCustomRange, customStart, customEnd, closedSet, noDataSet]);
  const chartData = useMemo(() => visibleDates.map((date) => {
    const row = { date, event: eventsOn(date).join("、"), closed: closedSet.has(date) };
    selected.forEach((k) => { const r = recOf(k, date); row[k] = r && r.s !== null ? r.s : null; });
    return row;
  }), [visibleDates, selected, recOf, eventsOn, closedSet]);
  const chartMarks = useMemo(() => {
    const out = { closed: [], nodata: [], d2: [], d7: [], strong: [], semi: [], ev: [] };
    visibleDates.forEach((d) => {
      if (closedSet.has(d)) out.closed.push(d);
      if (noDataSet.has(d)) out.nodata.push(d);
      const dd = parseInt(d.slice(8, 10), 10) % 10;
      if (dd === 2) out.d2.push(d);
      if (dd === 7) out.d7.push(d);
      const names = eventsOn(d);
      if (!names.length) return;
      if (isStrong(d)) out.strong.push({ date: d, name: names.find((n) => strongNames.has(n)) || names[0] });
      else if (isSemi(d)) out.semi.push({ date: d, name: names.find((n) => semiNames.has(n)) || names[0] });
      else out.ev.push({ date: d, name: names[0] });
    });
    return out;
  }, [visibleDates, closedSet, noDataSet, eventsOn, isStrong, isSemi, strongNames, semiNames]);
  // 台別チャート（選んだ期間の累計差枚）
  const cumSeries = useCallback((key, dates) => {
    let cum = 0, started = false, last = null;
    const raw = dates.map((date) => {
      const r = recOf(key, date);
      if (r && r.s !== null) { cum += r.s; started = true; last = date; }
      return { date, value: started ? cum : null };
    });
    const series = raw.map((pt) => (last && pt.date > last ? { ...pt, value: null } : pt));
    return { series, total: cum, count: raw.filter((pt, i) => { const r = recOf(key, dates[i]); return r && r.s !== null; }).length };
  }, [recOf]);
  const machineSummaries = useMemo(() => selected.map((k) => {
    const m = machineByKey.get(k);
    if (!m) return null;
    return { key: k, m, ...cumSeries(k, visibleDates) };
  }).filter(Boolean), [selected, machineByKey, cumSeries, visibleDates]);
  // 日別データ＋この日までの差枚推移（7/10/20/30日間）
  const viewDateList = useMemo(() => (effViewDate ? allMachines.map((m) => ({ m, r: recOf(m.key, effViewDate) })).filter((x) => x.r) : EMPTY), [allMachines, recOf, effViewDate]);
  const viewWindowDates = useMemo(() => pageDates.filter((d) => d <= effViewDate).slice(-viewWindow), [pageDates, effViewDate, viewWindow]);
  const viewWindowSeries = useMemo(() => viewDateList.map(({ m }) => {
    const { series, total } = cumSeries(m.key, viewWindowDates);
    const zero = viewWindowDates.length ? [{ date: addDays(viewWindowDates[0], -1), value: 0 }] : [];
    return { key: m.key, m, total, series: [...zero, ...series] };
  }), [viewDateList, viewWindowDates, cumSeries]);
  // 〇のつく日 平均差枚（全期間）
  const luckyDay = useMemo(() => {
    if (luckyDigit === null) return null;
    const ds = pageDates.filter((d) => parseInt(d.slice(8, 10), 10) % 10 === luckyDigit);
    if (!ds.length) return { stats: [], dayCount: 0, avgTotal: null };
    const stats = allMachines.map((m) => {
      let sum = 0, n = 0;
      ds.forEach((d) => { const r = recOf(m.key, d); if (r && r.s !== null) { sum += r.s; n += 1; } });
      return n ? { key: m.key, m, avg: sum / n, count: n } : null;
    }).filter(Boolean).sort((a, b) => b.avg - a.avg);
    const totals = ds.map((d) => allMachines.reduce((a, m) => { const r = recOf(m.key, d); return a + (r && r.s !== null ? r.s : 0); }, 0));
    return { stats, dayCount: ds.length, avgTotal: totals.reduce((a, b) => a + b, 0) / totals.length };
  }, [luckyDigit, pageDates, allMachines, recOf]);
  // 台同士の相関
  const machineCorrelations = useMemo(() => {
    if (viewMode !== "page") return EMPTY;
    const maps = pageMachines.map((m) => ({ m, map: recIndex.get(m.key) }));
    const out = [];
    for (let i = 0; i < maps.length; i++) for (let j = i + 1; j < maps.length; j++) {
      const A = maps[i], B = maps[j];
      const xs = [], ys = [];
      A.map.forEach((ra, d) => { const rb = B.map.get(d); if (rb && ra.s !== null && rb.s !== null) { xs.push(ra.s); ys.push(rb.s); } });
      if (xs.length < 10) continue;
      const r = pearsonCorrelation(xs, ys);
      if (r !== null && Math.abs(r) >= 0.4) out.push({ a: A.m, b: B.m, r, n: xs.length });
    }
    return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 60);
  }, [viewMode, pageMachines, recIndex]);
  // 総差枚しきい値分析
  const thresholdAnalyses = useMemo(() => selected.map((k) => {
    const m = machineByKey.get(k);
    if (!m) return null;
    const series = m.recs.filter((r) => r.s !== null).map((r) => ({ date: r.date, sada: r.s }));
    const baseRate = computeBaseRate(series);
    const pairs = buildTrailingPairs(series, analysisWindow);
    const d2 = pairs.filter((p) => parseInt(p.nextDate.slice(8, 10), 10) % 10 === 2);
    const d7 = pairs.filter((p) => parseInt(p.nextDate.slice(8, 10), 10) % 10 === 7);
    return { key: k, m, baseRate, validDays: series.length, overall: findBestThresholds(pairs, 5, baseRate), digit2: findBestThresholds(d2, 3, baseRate), digit7: findBestThresholds(d7, 3, baseRate), nAll: pairs.length, n2: d2.length, n7: d7.length };
  }).filter(Boolean), [selected, machineByKey, analysisWindow]);

  // このページのデータ（日付単位の削除・全削除）。アナスロ保存データから、このページの機種の行だけを消す。
  async function rewriteRawDays(updates) {
    const next = { ...rawRef.current };
    Object.entries(updates).forEach(([d, v]) => { if (v) next[d] = v; else delete next[d]; });
    rawRef.current = next;
    const weeks = Array.from(new Set(Object.keys(updates).map(weekStartOf)));
    for (const w of weeks) {
      const bucket = {};
      Object.keys(next).forEach((d) => { if (weekStartOf(d) === w) bucket[d] = next[d]; });
      if (Object.keys(bucket).length) await storage.set(RAW_PREFIX + w, JSON.stringify(bucket));
      else await storage.delete(RAW_PREFIX + w);
    }
    await storage.set(RAW_INDEX, JSON.stringify(Object.keys(next).sort()));
    setRaw(next);
  }
  function withoutPageRows(date) {
    const rows = unpackDay(rawRef.current[date]);
    const rest = rows.filter((r) => !pageNameKeys.has(resolve(effectiveModelName(r, noModel))));
    return { removed: rows.length - rest.length, packed: rest.length ? packDay(rest) : null };
  }
  async function deletePageDate(date) {
    const prev = rawRef.current[date];
    const { removed, packed } = withoutPageRows(date);
    try {
      await rewriteRawDays({ [date]: packed });
      pushUndo({ label: `${currentPage.name || "ページ"} ${date} の${removed}台分を削除`, kind: "raw", date, prev });
      setPageStatus({ type: "ok", msg: `${date} のこのページのデータ（${removed}台）を削除しました。` });
    } catch (e) { setPageStatus({ type: "error", msg: `削除に失敗しました：${errMsg(e)}` }); }
    setConfirmDeleteDate(null);
  }
  async function resetPageData() {
    const updates = {};
    pageDates.forEach((d) => { updates[d] = withoutPageRows(d).packed; });
    try {
      await rewriteRawDays(updates);
      setPageStatus({ type: "ok", msg: `このページのデータ（${pageDates.length}日分）を削除しました。` });
    } catch (e) { setPageStatus({ type: "error", msg: `削除に失敗しました：${errMsg(e)}` }); }
    setConfirmReset(false);
  }

  // =========================================================================
  // 全体データ（民レポ）
  // =========================================================================
  const [modelHist, setModelHist] = useState("");
  const dailyTotals = useMemo(() => [...ovrDates].reverse().map((d) => {
    const s = ovr[d];
    let tot = 0, g = 0, n = 0;
    s.modelRows.forEach((r) => {
      if (r.total && r.avgSada !== null && r.avgGsu !== null) { tot += r.avgSada * r.total; g += r.avgGsu * r.total; n += r.total; }
    });
    const marks = s.modelRows.map((r) => ({ name: r.name, mark: classifyMinRepoMark(r) })).filter((x) => x.mark);
    return { date: d, total: n ? tot : null, avg: n ? tot / n : null, avgG: n ? g / n : null, n, marks };
  }), [ovrDates, ovr]);
  const [ovrGridEventFilter, setOvrGridEventFilter] = useState([]);
  const ovrGridDates = useMemo(() => {
    if (!ovrGridEventFilter.length) return [...ovrDates].slice(-30).reverse();
    return ovrDates.filter((d) => {
      const names = eventsOn(d);
      if (!names.length) return ovrGridEventFilter.includes(NO_EVENT_LABEL);
      return names.some((n) => ovrGridEventFilter.includes(n));
    }).reverse();
  }, [ovrDates, ovrGridEventFilter, eventsOn]);
  // ---- 今日の見通し（v0.4.0）----
  const [outlookAll, setOutlookAll] = useState(false);
  const [noonModel, setNoonModel] = useState(0);
  const [noonG, setNoonG] = useState("");
  const [noonN, setNoonN] = useState("");
  const [noonTotal, setNoonTotal] = useState(false);
  const [noonStrong, setNoonStrong] = useState(true);
  const outlook = useMemo(() => {
    if (viewMode !== "overall" || !effOutlookDate) return null;
    try { return buildOutlook({ ovr, target: effOutlookDate, eventsOn, isTargetOn, resolve, weekPlay, weekRecMap, isStrong }); } catch (e) { return null; }
  }, [viewMode, ovr, effOutlookDate, eventsOn, isTargetOn, resolve, weekPlay, weekRecMap, isStrong]);
  // v0.4.23：抽選が少ない日だけ、今週（月曜〜前日）よく回されている上位15%の機種（✓登録なし）に🔥
  //   12/17エクスポート：101日・584機種日で店全体より +3.6pt（95%範囲 +1.8〜+5.4、前+2.2/中+4.5/新+5.9）。全部の日だと10/27以降は効かないのでランクには入れない
  // v0.4.25：🧊今週（月曜〜前日）の回され方が下位15%の機種。12/21エクスポート：残りの日の勝率が直近30日より −2.6pt（−4.0〜−1.1、前半−3.3/後半−2.5）
  const weekCold = useMemo(() => {
    if (!outlook || !effOutlookDate) return new Set();
    const ws = weekStartOf2(effOutlookDate);
    const keys = new Set(); Object.keys(ovr).filter((d) => d >= ws && d < effOutlookDate).forEach((d) => (ovr[d].modelRows || []).forEach((r) => { if (!r.isVariety && r.total >= 3) keys.add(resolve(r.name)); }));
    const vals = [...keys].map((k) => [k, weekPlayRec.rangeOf(k, ws, effOutlookDate).v]).filter((x) => x[1] !== null).sort((a, b) => a[1] - b[1]);
    if (vals.length < 10) return new Set();
    return new Set(vals.filter((x, i) => (i + 0.5) / vals.length <= 0.15).map((x) => x[0]));
  }, [outlook, effOutlookDate, ovr, resolve, weekPlayRec]);
  const hiddenTop = useMemo(() => {
    if (!outlook || !effOutlookDate) return new Set();
    if (eventsOn(effOutlookDate).some((e) => CROWD_EVENTS.includes(e))) return new Set();
    const ws = weekStartOf2(effOutlookDate);
    const keys = new Set(); Object.keys(ovr).filter((d) => d >= ws && d < effOutlookDate).forEach((d) => (ovr[d].modelRows || []).forEach((r) => { if (!r.isVariety && r.total >= 3) keys.add(resolve(r.name)); }));
    const vals = [...keys].map((k) => [k, weekPlayRec.rangeOf(k, ws, effOutlookDate).v]).filter((x) => x[1] !== null).sort((a, b) => a[1] - b[1]);
    if (vals.length < 10) return new Set();
    const reg = new Set((weekRecMap[ws] || []).map((n) => resolve(n)));
    return new Set(vals.filter((x, i) => (i + 0.5) / vals.length >= 0.85 && !reg.has(x[0])).map((x) => x[0]));
  }, [outlook, effOutlookDate, eventsOn, ovr, resolve, weekPlayRec, weekRecMap]);
  // ---- イベントを選んで過去を見る（v0.2.2）----
  const [evHist, setEvHist] = useState("");
  const allEventNames = useMemo(() => {
    const set = new Set(kv[KEYS.eventNames]);
    Object.values(dateEvent).forEach((c) => splitNames(c).forEach((n) => set.add(n)));
    return [...set].sort((a, b) => a.localeCompare(b, "ja"));
  }, [kv, dateEvent]);
  const evHistory = useMemo(() => {
    if (!evHist || viewMode !== "overall") return null;
    const match = (d) => (evHist === NO_EVENT_LABEL ? !eventsOn(d).length : eventsOn(d).includes(evHist));
    const dates = ovrDates.filter(match).reverse();
    const totals = dailyTotals.filter((t) => match(t.date));
    const stat = {};
    dates.forEach((d) => ovr[d].modelRows.forEach((r) => {
      const k = resolve(r.name);
      const st = stat[k] || (stat[k] = { key: k, n: 0, sum: 0, sumN: 0, marks: 0, target: 0, targetMarks: 0 });
      st.n += 1;
      if (r.avgSada !== null) { st.sum += r.avgSada; st.sumN += 1; }
      const mk = classifyMinRepoMark(r);
      if (mk) st.marks += 1;
      if (isTargetOn(d, k)) { st.target += 1; if (mk) st.targetMarks += 1; }
    }));
    const models = Object.values(stat).map((x) => ({ ...x, avg: x.sumN ? x.sum / x.sumN : null, markRate: x.marks / x.n }))
      .sort((a, b) => b.markRate - a.markRate || (b.avg ?? -1e9) - (a.avg ?? -1e9));
    const dig = {};
    dates.forEach((d) => ovr[d].digitRows.forEach((r) => {
      const x = dig[r.name] || (dig[r.name] = { name: r.name, sum: 0, n: 0, hidden: 0, wins: 0, total: 0 });
      if (r.avgSada !== null) { x.sum += r.avgSada; x.n += 1; } else if (r.hiddenNegative) x.hidden += 1;
      if (r.total) { x.wins += r.wins; x.total += r.total; }
    }));
    const avgTotal = totals.filter((t) => t.total !== null);
    return {
      dates, totals, models, digits: Object.values(dig),
      avgTotal: avgTotal.length ? avgTotal.reduce((a, t) => a + t.total, 0) / avgTotal.length : null,
      avgPer: avgTotal.length ? avgTotal.reduce((a, t) => a + t.avg, 0) / avgTotal.length : null,
    };
  }, [evHist, viewMode, ovrDates, ovr, dailyTotals, eventsOn, resolve, isTargetOn]);
  const ovrGridRows = useMemo(() => {
    const cnt = {};
    ovrDates.forEach((d) => ovr[d].modelRows.forEach((r) => { const k = resolve(r.name); cnt[k] = Math.max(cnt[k] || 0, r.total || 1); }));
    return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b));
  }, [ovrDates, ovr, resolve]);
  const ovrMark = useMemo(() => {
    const m = {};
    ovrDates.forEach((d) => ovr[d].modelRows.forEach((r) => { const k = resolve(r.name); (m[k] = m[k] || {})[d] = { mark: classifyMinRepoMark(r), variety: r.isVariety }; }));
    return m;
  }, [ovrDates, ovr, resolve]);

  // =========================================================================
  // 描画
  // =========================================================================
  if (!loaded) return <div style={{ padding: 24, color: "#8b93a3", fontSize: 13, fontFamily: "sans-serif" }}>読み込み中...</div>;

  const pickTitle = engine && engine.pick.target ? (() => {
    const t = engine.pick.target;
    const closedSk = [], noDataSk = [];
    for (let x = addDays(engine.pick.lastDate, 1); x < t; x = addDays(x, 1)) (closedSet.has(x) ? closedSk : noDataSk).push(md(x));
    return `${md(t)}のピックアップ（実測パターン方式）${closedSk.length ? `　※${closedSk.join("・")}は店休日` : ""}${noDataSk.length ? `　※${noDataSk.join("・")}は台ごとのデータなし（${md(engine.pick.lastDate)}の結果で予想）` : ""}`;
  })() : "ピックアップ（実測パターン方式）";

  // ---- 機種ページの部品（プラザ2と同じ見た目）----
  // イベントの複数選択（機種ページのマトリクス表と全体データのマトリクスで共通）
  const renderEventMultiSelect = (selectedList = gridEventFilter, setList = setGridEventFilter) => (
    <div className="scrollbar" style={{ maxHeight: 120, overflowY: "auto", display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10, padding: 8, background: "#12161d", border: "1px solid #2a323f", borderRadius: 6 }}>
      {[NO_EVENT_LABEL, ...allEventNames].map((n) => {
        const active = selectedList.includes(n);
        const noEv = n === NO_EVENT_LABEL;
        return (
          <button key={n} onClick={() => setList((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]))} style={{
            fontSize: 11, padding: "4px 9px", borderRadius: 999, cursor: "pointer",
            border: active ? `1px solid ${noEv ? "#8b93a3" : "#7aa2f7"}` : noEv ? "1px dashed #3a4353" : "1px solid #2a323f",
            background: active ? (noEv ? "rgba(139,147,163,0.15)" : "rgba(122,162,247,0.15)") : "transparent",
            color: active ? (noEv ? "#c7cbd4" : "#7aa2f7") : "#8b93a3",
          }}>{n}</button>
        );
      })}
    </div>
  );
  const gridHeadCell = (d) => {
    const c = goodCountByDate[d];
    const rate = c && c.n ? c.good / c.n : null;
    return (
      <th key={d} className="mono" title={c ? `☆〇 ${c.good}台／判定できた台 ${c.n}台` : ""} style={{ background: "#12161d", padding: "4px 3px", borderBottom: "1px solid #2a323f", fontSize: 9, whiteSpace: "nowrap", fontWeight: 600, color: isStrong(d) ? "#e5484d" : isSemi(d) ? "#9ece6a" : eventsOn(d).length ? "#f2d24b" : "#5a6272" }}>
        {d.slice(5)}
        {c && <div style={{ fontSize: 8, fontWeight: 400, marginTop: 1, color: rate >= 0.5 ? "#e5697a" : rate >= 0.3 ? "#f2d24b" : "#5a6272" }}>☆〇{c.good}/{c.n}</div>}
      </th>
    );
  };
  const rowHeadStyle = { position: "sticky", left: 0, zIndex: 1, background: "#12161d", color: "#c7cbd4", padding: "4px 8px", borderBottom: "1px solid #1c2129", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 112, boxSizing: "border-box" };
  const renderSymbolGrid = (dates, list) => (!list.length || !dates.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>表示できるデータがまだありません。</div> : (
    <div className="scrollbar" style={{ overflowX: "auto", maxWidth: "100%", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
      <table style={{ borderCollapse: "collapse", fontSize: 11 }}>
        <thead><tr><th style={{ ...rowHeadStyle, zIndex: 2, borderBottom: "1px solid #2a323f" }} />{dates.map(gridHeadCell)}</tr></thead>
        <tbody>{list.map((m) => (
          <tr key={m.key}>
            <td title={machineLabel(m)} style={rowHeadStyle}>{machineLabel(m)}</td>
            {dates.map((d) => { const r = recAt(m, d); return (
              <td key={d} className="mono" title={r ? `G${fmt(r.g)} 差枚${fmtSigned(r.s)} BB${r.bb ?? "-"} RB${r.rb ?? "-"}${r.src === "m" ? "（代用）" : ""}${fingerprintOf(r, m.model) ? (fingerprintOf(r, m.model) === "clean" ? " 💎高設定っぽい出方" : " ⚡誤爆っぽい出方") : ""}` : ""} style={{ padding: "4px 3px", borderBottom: "1px solid #1c2129", textAlign: "center", color: r ? SYMBOL_COLORS[r.sym] : "#2a323f", fontWeight: 700, textDecoration: r && r.src === "m" ? "underline dotted" : undefined, background: isTargetOn(d, m.modelKey) ? "rgba(232,179,76,0.13)" : undefined }}>{r ? r.sym : "・"}{r && fingerprintOf(r, m.model) && <sup style={{ fontSize: 7, marginLeft: 1 }}>{fingerprintOf(r, m.model) === "clean" ? "💎" : "⚡"}</sup>}</td>
            ); })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  ));
  const renderExpGrid = (dates, list) => (!list.length || !dates.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>表示できるデータがまだありません。</div> : (
    <div className="scrollbar" style={{ overflowX: "auto", maxWidth: "100%", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
      <table style={{ borderCollapse: "collapse", fontSize: 11 }}>
        <thead><tr><th style={{ ...rowHeadStyle, zIndex: 2, borderBottom: "1px solid #2a323f" }} />{dates.map(gridHeadCell)}</tr></thead>
        <tbody>{list.map((m) => (
          <tr key={m.key}>
            <td title={machineLabel(m)} style={rowHeadStyle}>{machineLabel(m)}</td>
            {dates.map((d) => {
              const r = recAt(m, d);
              const e = r && r.exp;
              if (!e) return <td key={d} style={{ padding: "4px 3px", borderBottom: "1px solid #1c2129", textAlign: "center", color: "#2a323f" }}>・</td>;
              const v = Math.round(e.score * 100);
              return (
                <td key={d} className="mono" title={`期待度${v}　生の読み取り${Math.round(e.raw * 100)}　信頼度${e.confidence.toFixed(2)}　G${fmt(r.g)}`} style={{ padding: "4px 3px", borderBottom: "1px solid #1c2129", textAlign: "center", color: fiveBandColor(v), background: isTargetOn(d, m.modelKey) ? "rgba(232,179,76,0.13)" : undefined }}>
                  <span style={{ display: "inline-flex", alignItems: "baseline", gap: 1 }}>{e.lowGsuFlag && <span style={{ fontSize: 8 }}>▼</span>}<span>{v}</span><sub style={{ fontSize: 8, color: "#5a6272" }}>{Math.round(e.raw * 100)}</sub></span>
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  ));
  const chipBtn = (active) => ({ fontSize: 12, padding: "6px 10px", borderRadius: 6, cursor: "pointer", border: `1px solid ${active ? "#4fd1c5" : "#2a323f"}`, background: active ? "rgba(79,209,197,0.12)" : "transparent", color: active ? "#4fd1c5" : "#c7cbd4" });
  const MiniChart = ({ title, series, total, height, axis, marks }) => (
    <div style={{ background: "#0e1218", border: "1px solid #232b37", borderRadius: 10, overflow: "hidden", minWidth: 0 }}>
      <div className="mono" style={{ background: "#e7e9ee", color: "#12161d", fontWeight: 700, fontSize: 12, textAlign: "center", padding: "3px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>[{title}]</div>
      <div style={{ position: "relative", height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={series} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#232b37" strokeDasharray="2 3" />
            <YAxis hide={!axis} width={axis ? 36 : 0} tick={{ fontSize: 9, fill: "#4a5262" }} axisLine={false} tickLine={false} />
            <XAxis dataKey="date" hide />
            <Tooltip contentStyle={{ background: "#1b212b", border: "1px solid #2a323f", borderRadius: 6, fontSize: 11 }} />
            {marks && marks.closed.map((d) => { const band = getBandRange(series.map((x) => x.date), d); return band ? <ReferenceArea key={`c${d}`} x1={band.x1} x2={band.x2} fill="#5a6272" fillOpacity={0.28} stroke="none" /> : null; })}
            {marks && marks.d2.map((d) => <ReferenceLine key={`2${d}`} x={d} stroke={DIGIT2_COLOR} strokeDasharray="2 2" strokeOpacity={0.5} />)}
            {marks && marks.d7.map((d) => <ReferenceLine key={`7${d}`} x={d} stroke={DIGIT7_COLOR} strokeDasharray="2 2" strokeOpacity={0.5} />)}
            {marks && marks.strong.map((x) => <ReferenceLine key={`s${x.date}`} x={x.date} stroke="#e5484d" strokeDasharray="4 2" strokeWidth={1.5} />)}
            <Line type="monotone" dataKey="value" stroke="#3ecf8e" strokeWidth={1.75} dot={false} connectNulls isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        <div className="mono" style={{ position: "absolute", right: 6, bottom: 4, fontSize: axis ? 16 : 13, fontWeight: 800, color: "#f2d24b", textShadow: "0 0 8px rgba(242,210,75,0.35)" }}>{total === null ? "―" : `${total >= 0 ? "+" : ""}${Math.round(total).toLocaleString()}枚`}</div>
      </div>
    </div>
  );
  const renderThresholdResult = (result, label, pairsCount, minSample) => {
    if (!result) return <div style={{ fontSize: 11, color: "#5a6272", marginBottom: 6 }}>{label}：十分なデータがありません（有効な組み合わせ {pairsCount}件、最低{minSample}件必要）</div>;
    const line = (b, dir) => (b ? (
      <div style={{ fontSize: 12, color: "#c7cbd4" }}>
        総差枚が <span className="mono" style={{ color: "#e8b34c" }}>{fmtSigned(b.threshold)}枚</span> {dir} → 翌日プラス率 <span style={{ color: "#9ece6a", fontWeight: 700 }}>{Math.round(b.winRate * 100)}%</span>（{b.sampleSize}件中、平均{fmtSigned(b.avgNext)}枚）
      </div>
    ) : <div style={{ fontSize: 11, color: "#5a6272" }}>{dir}パターン：この台の基準勝率を上回るしきい値は見つかりませんでした</div>);
    return <div style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: "#8b93a3", marginBottom: 2 }}>{label}</div>{line(result.bestAbove, "以上")}{line(result.bestBelow, "以下")}</div>;
  };

  return (
    <div style={{ fontFamily: "'Inter','Hiragino Sans',sans-serif", background: "#12161d", color: "#e7e9ee", minHeight: "100%", padding: "20px max(12px, env(safe-area-inset-right)) 90px max(12px, env(safe-area-inset-left))", boxSizing: "border-box", overflowX: "hidden", maxWidth: "100vw" }}>
      <style>{`
        .mono { font-family: 'JetBrains Mono','Menlo',monospace; font-variant-numeric: tabular-nums; }
        input[type="date"] { color-scheme: dark; }
        .scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
        .scrollbar::-webkit-scrollbar-thumb { background: #333c4a; border-radius: 3px; }
        .tab { cursor: pointer; border: 1px solid #2a323f; border-radius: 8px 8px 0 0; padding: 8px 12px; font-size: 12px; font-weight: 700; background: #1b212b; color: #8b93a3; }
        .tab.active { background: #12161d; color: #e8b34c; border-bottom: 1px solid #12161d; }
        .grid2 { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 14px; }
        .tracker-grid { display: grid; grid-template-columns: minmax(0,380px) minmax(0,1fr); gap: 14px; align-items: start; }
        .mini-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
        .mini-grid.wide { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
        table td, table th { box-sizing: border-box; }
        @media (max-width: 860px) {
          .grid2, .tracker-grid { grid-template-columns: minmax(0,1fr); }
        }
        @media (max-width: 520px) {
          .mini-grid, .mini-grid.wide { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; }
          .tab { padding: 8px 10px; font-size: 12px; }
        }
      `}</style>
      <datalist id="model-names">{knownModelNames.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="event-names">{kv[KEYS.eventNames].map((n) => <option key={n} value={n} />)}</datalist>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, letterSpacing: "0.14em", color: "#e8b34c", fontWeight: 600 }}>TAMAYA HONTEN DATA TERMINAL</div>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "4px 0 2px", display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          玉屋本店 台データ推移トラッカー<span className="mono" style={{ fontSize: 12, color: "#5a6272" }}>v{APP_VERSION}</span>
        </h1>
      </div>

      {loadErrors.map((e, i) => <div key={i} style={{ ...S.card, borderColor: "#7a3038", color: "#e5697a", fontSize: 12 }}>⚠ {e}</div>)}
      {notice && (
        <div style={{ ...S.card, borderColor: notice.type === "ok" ? "#2f4a2a" : "#7a3038", display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: notice.type === "ok" ? "#9ece6a" : "#e5697a" }}>
          <span>{notice.msg}</span>
          <button onClick={() => setNotice(null)} style={{ background: "none", border: "none", color: "#5a6272", cursor: "pointer" }}><X size={14} /></button>
        </div>
      )}

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className={`tab${viewMode === "common" ? " active" : ""}`} onClick={() => setViewMode("common")}>🔧 共通設定</div>
        <div className={`tab${viewMode === "overall" ? " active" : ""}`} onClick={() => setViewMode("overall")}>📊 全体データ</div>
        {pages.map((p, i) => (
          <div key={p.id} className={`tab${viewMode === "page" && p.id === activePageId ? " active" : ""}`} onClick={() => { setActivePageId(p.id); setViewMode("page"); }}>
            {p.name && p.name.trim() ? p.name : `機種${i + 1}`}
          </div>
        ))}
        {unlocked && <div className="tab" style={{ color: "#4fd1c5" }} onClick={addPage}><Plus size={12} style={{ verticalAlign: -2 }} /> ページ追加</div>}
      </div>
      <div style={{ borderTop: "1px solid #2a323f", marginBottom: 14 }} />

      {/* =================================================================== 共通設定 */}
      {viewMode === "common" && (
        <div style={{ maxWidth: 820 }}>
          {pages.length > 0 && rawDates.length > 0 && (
            <div style={S.card}>
              <div style={S.h}>🎨 スプレッドシートに色付け（ピックアップのランク）</div>
              <div style={S.note}>全ページのピックアップのランク（台番・ランク・狙い）を書き出します。スプレッドシートの「ランク」タブのA1に貼り、メニュー「🎨 玉屋 → ② 色をつける（ランク＋予想）」（スマホは「ランク」タブのI1のチェック）で、配置図の台番のマスに色がつきます（行・列・罫線はそのまま）。ランクの色：{Object.entries(SHEET_COLOR_NAMES).map(([g, c]) => `${g}${c}`).join("・")}。自分の予想（赤・オレンジ・青）と重なるとピンク・紫・茶色。★★超本命は台番が太字＋下線、★本命は太字、▽後回しは灰色の字。初回だけ、拡張機能 → Apps Script にスクリプトを貼って保存してください。</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0" }}>
                <button disabled={rankBusy} onClick={() => { setRankBusy(true); setTimeout(buildRankExport, 30); }} style={chipBtn(false)}>{rankBusy ? "作成中…" : "① ランクを作る"}</button>
                {rankExport && <button onClick={() => copyText(rankExport.text, "ランク")} style={chipBtn(true)}>② ランクをコピー</button>}
                <button onClick={() => copyText(SHEET_COLOR_SCRIPT, "スクリプト")} style={{ ...S.ghost }}>スクリプトをコピー（初回だけ）</button>
              </div>
              {rankCopyMsg && <div style={{ fontSize: 12, color: "#9ece6a", marginBottom: 6 }}>{rankCopyMsg}</div>}
              {rankExport && (
                <div>
                  <div style={{ fontSize: 12, color: "#c7cbd4", marginBottom: 6 }}>予想日 {rankExport.target}：{rankExport.n}台（{["SS", "S", "A", "B", "C", "D", "E"].filter((g) => rankExport.count[g]).map((g) => <span key={g} style={{ color: GRADE_COLORS[g], marginRight: 6 }}>{g}{rankExport.count[g]}</span>)}）{rankExport.nmInfo && <span style={{ color: "#f2a541" }}>　🆕新台{rankExport.nmInfo.n}台（{md(rankExport.nmInfo.date)}開放）をSSで含む</span>}</div>
                  <textarea readOnly value={rankExport.text} onFocus={(e) => e.target.select()} style={{ width: "100%", boxSizing: "border-box", height: 90, fontSize: 11, background: "#12161d", color: "#c7cbd4", border: "1px solid #2a323f", borderRadius: 6, fontFamily: "monospace" }} />
                </div>
              )}
            </div>
          )}
          {newMachineNow && (newMachineNow.status === "open" || newMachineNow.status === "waiting") && (
            <div style={{ ...S.card, borderColor: "#f2a541" }}>
              <div style={S.h}>🆕 新台開放{newMachineNow.status === "waiting" ? (newMachineNow.openDate ? `（${md(newMachineNow.openDate)}開放予定）` : "（入れ替え待ち・開放日未登録）") : ""}</div>
              <div style={{ fontSize: 14, color: "#e7e9ee", margin: "4px 0 6px", lineHeight: 1.6 }}>
                {md(newMachineNow.replaceDate)}入れ替え → {newMachineNow.status === "open" ? <b style={{ color: "#f2a541" }}>{md(defaultOutlookDate)}（{WD[weekdayOf(defaultOutlookDate)]}）開放</b> : newMachineNow.openDate ? `${md(newMachineNow.openDate)}開放` : "開放日は未登録"}：<b>{newMachineNow.slots.length}台</b>
              </div>
              <div className="mono" style={{ fontSize: 13, color: "#f2d24b", background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "6px 8px", wordBreak: "break-all", marginBottom: 6 }}>{newMachineNow.ranges}</div>
              <div style={{ fontSize: 11, color: "#8b93a3", lineHeight: 1.6 }}>
                前にあった機種：{[...new Set(Object.values(newMachineNow.prevModels))].map((m) => displayNameOf[resolve(m)] || m).join("・")}<br />
                {newMachineNow.status === "open" ? "今日はこの台番をすべて S（予想勝率70%）・🆕にします（スプレッドシートの書き出しにも入ります）。" : "開放の日になると、この台番を S・🆕にします（今はランクを変えていません）。"}<br />
                根拠：過去5回の初日は勝率65〜76%、平均+1300〜+4800枚（ほかの台は36〜53%）。強いのは初日だけで、2日目以降は普通に扱います。台番は「入れ替えの日から消えたままの番号」です（{newMachineNow.before.map(md).join("・")} にあって {newMachineNow.after.map(md).join("・")} に無い）。
              </div>
            </div>
          )}
          {!unlocked ? (
            <div style={S.card}>
              <div style={{ ...S.h, display: "flex", alignItems: "center", gap: 6 }}><Lock size={14} /> ロック中です</div>
              <div style={S.note}>暗証番号を入れると、民レポ・アナスロの入力、イベント・店休日の登録、ページの編集などができます（この画面だけの解除で、再読み込みすると戻ります）。</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input type="password" inputMode="numeric" value={pin} onChange={(e) => { setPin(e.target.value); setPinError(false); }} onKeyDown={(e) => e.key === "Enter" && handleUnlock()} placeholder="暗証番号" style={{ ...S.input, flex: 1, borderColor: pinError ? "#e5697a" : "#2a323f" }} />
                <button onClick={handleUnlock} style={S.btn("#e8b34c", "#1b1508")}>解除</button>
              </div>
              {pinError && <Status s={{ type: "error", msg: "暗証番号が違います。" }} />}
            </div>
          ) : (
            <>
              {pages.length > 1 && (
                <div style={S.card}>
                  <div style={S.h}>📑 ページ（タブ）の並び順</div>
                  <div style={S.note}>▲▼で入れ替えると、上のタブの並びがすぐ変わります（全員の画面に反映）。</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                    {pages.map((pg, i) => (
                      <div key={pg.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 6px", border: "1px solid #2a323f", borderRadius: 6 }}>
                        <span className="mono" style={{ width: 20, color: "#5a6272", fontSize: 12 }}>{i + 1}</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: "#c7cbd4", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pg.name || "（無題）"}</span>
                        <button aria-label={`${pg.name}を上へ`} disabled={i === 0} onClick={() => movePage(pg.id, -1)} style={{ ...S.ghost, padding: "4px 12px", fontSize: 13, opacity: i === 0 ? 0.3 : 1 }}>▲</button>
                        <button aria-label={`${pg.name}を下へ`} disabled={i === pages.length - 1} onClick={() => movePage(pg.id, 1)} style={{ ...S.ghost, padding: "4px 12px", fontSize: 13, opacity: i === pages.length - 1 ? 0.3 : 1 }}>▼</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {(suspiciousAliases.length > 0 || suspiciousNoMaps.length > 0) && (
                <div style={{ ...S.card, borderColor: "#7a3038", background: "#24161a" }}>
                  <div style={{ ...S.h, color: "#e5697a" }}>⚠ 間違っている可能性が高い機種名の対応があります</div>
                  <div style={{ fontSize: 12, color: "#c7cbd4", lineHeight: 1.6, marginBottom: 8 }}>
                    名前が似ていない機種どうしや、登録した日のアナスロで確認できない台番号が「同じ機種」として登録されています。台移動の日や、欠けた台を個別台で埋めた日に、以前の版が別の日の配置を見て自動で登録してしまったものです。このままだと別の機種のデータが混ざります。
                    {suspiciousAliases.map((k) => <div key={k} className="mono" style={{ color: "#e8b34c" }}>・{k} → {aliases[k]}</div>)}
                    {suspiciousNoMaps.map((no) => <div key={no} className="mono" style={{ color: "#e8b34c" }}>・台番号{no}：{noModel[no].anasloName} → {noModel[no].model}</div>)}
                  </div>
                  <button onClick={removeSuspicious} style={S.btn("#e5697a")}>これらをまとめて削除する</button>
                  <div style={{ fontSize: 11, color: "#8b93a3", marginTop: 6 }}>削除しても右下の「操作履歴」から元に戻せます。</div>
                </div>
              )}
              <div style={S.card}>
                <div style={S.h}>① 民レポ（機種別サマリー＋バラエティ＋末尾別データ）</div>
                <div style={S.note}>民レポの表を上から下までそのまま貼り付けてください。同じ日のアナスロがあれば、機種名と台数を自動で照合します。</div>
                <input type="date" value={ovrDate} onChange={(e) => loadOvrDate(e.target.value)} style={{ ...S.input, marginBottom: 8 }} />
                {closedNotice(ovrDate) || <div style={{ fontSize: 11, color: ovr[ovrDate] ? "#9ece6a" : "#5a6272", marginBottom: 8 }}>{ovr[ovrDate] ? "この日は登録済み（保存すると上書き）" : "この日はまだ未登録です"}</div>}
                {eventsOn(ovrDate).length > 0 && <div style={{ fontSize: 12, color: "#e8b34c", marginBottom: 8 }}><Flag size={11} style={{ verticalAlign: -1 }} /> この日のイベント：{eventsOn(ovrDate).join("、")}</div>}
                <textarea className="scrollbar" rows={8} disabled={closedSet.has(ovrDate)} value={ovrText} onChange={(e) => setOvrText(e.target.value)} placeholder={"機種\t平均差枚\t平均G数\t勝率\t出率\n…"} style={{ ...S.textarea, ...lockedArea(ovrDate) }} />
                <button disabled={busy || closedSet.has(ovrDate)} onClick={handleSaveOverall} style={{ ...S.btn("#e8b34c", "#1b1508"), width: "100%", opacity: busy ? 0.6 : 1, ...lockedArea(ovrDate) }}>{busy ? "保存中..." : "この日の民レポを保存"}</button>
                <Status s={ovrStatus} />
              </div>

              <div style={S.card}>
                <div style={S.h}>② アナスロ（全台の一覧表）</div>
                <div style={S.note}>アナスロの表をそのまま貼り付けてください（後ろの空白列・空行・「平均」行は自動で無視します）。正式名称が一致するページに自動で反映されます。</div>
                <input type="date" value={anaDate} onChange={(e) => loadAnaDate(e.target.value)} style={{ ...S.input, marginBottom: 8 }} />
                <div style={{ fontSize: 11, color: raw[anaDate] ? "#9ece6a" : "#5a6272", marginBottom: 8 }}>{raw[anaDate] ? `この日は登録済み（${unpackDay(raw[anaDate]).length}台）` : "この日はまだ未登録です"}</div>
                {closedNotice(anaDate)}
                <textarea className="scrollbar" rows={8} disabled={closedSet.has(anaDate)} value={anaText} onChange={(e) => setAnaText(e.target.value)} placeholder={"機種名\t台番号\tG数\t差枚\tBB\tRB\t合成確率\tBB確率\tRB確率\n…"} style={{ ...S.textarea, ...lockedArea(anaDate) }} />
                <button disabled={busy || closedSet.has(anaDate)} onClick={() => handleSaveAnaslo(false)} style={{ ...S.btn("#4fd1c5", "#0b1f1c"), width: "100%", opacity: busy ? 0.6 : 1, ...lockedArea(anaDate) }}>{busy ? "保存中..." : "この日のアナスロを保存"}</button>
                {anaDup && (
                  <div style={{ marginTop: 8, padding: 10, borderRadius: 6, background: "#2a1418", border: "1px solid #7a3038", color: "#e5697a", fontSize: 12 }}>
                    ⚠ この内容は {anaDup} と完全に同じです。日付を間違えていませんか？
                    <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                      <button style={S.ghost} onClick={() => handleSaveAnaslo(true)}>間違いない・保存する</button>
                      <button style={S.ghost} onClick={() => setAnaDup(null)}>取消</button>
                    </div>
                  </div>
                )}
                <Status s={anaStatus} />
              </div>

              <div style={S.card}>
                <div style={S.h}>③ 民レポ 個別台データ（アナスロが遅い日の代用）</div>
                <div style={S.note}>民レポの機種ページの表を「○○ データ一覧」の行ごと貼ると、機種名を自動で読み取ります。後でアナスロが入ると自動で上書きされます。アナスロで別の機種名にまとめて表示されている台（例：沖ドキGOLDとゴージャス）は、ここで一度貼ると台番号で正しく振り分けるようになります。</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                  <input type="date" value={kbDate} onChange={(e) => setKbDate(e.target.value)} style={S.input} />
                  <input list="model-names" value={kbModel} onChange={(e) => setKbModel(e.target.value)} placeholder="機種名（表の上の行が無い時だけ）" style={{ ...S.input, flex: "1 1 200px" }} />
                </div>
                {(() => { const pr = parseMinRepoIndividual(kbText); if (!pr.model) return null; const singles = pr.rows.filter((r) => r.m); return <div style={{ fontSize: 11, color: "#9ece6a", marginBottom: 8 }}>{singles.length ? `読み取った台：${singles.map((r) => `${r.no}番 ${r.m}（差枚${fmtSigned(r.s)}・G${fmt(r.g)}・BB${r.bb ?? "-"}・RB${r.rb ?? "-"}）`).join("、")}` : `読み取った機種名：${pr.model}（${pr.rows.length}台）`}</div>; })()}
                {closedNotice(kbDate)}
                <textarea className="scrollbar" rows={6} disabled={closedSet.has(kbDate)} value={kbText} onChange={(e) => setKbText(e.target.value)} placeholder={"○○ データ一覧\n台番\t差枚\tG数\t出率\tBB\tRB\t合成\tBB率\tRB率\n…"} style={{ ...S.textarea, ...lockedArea(kbDate) }} />
                <button disabled={busy || closedSet.has(kbDate)} onClick={handleSaveIndividual} style={{ ...S.btn("#bb9af7"), width: "100%", opacity: busy ? 0.6 : 1, ...lockedArea(kbDate) }}>{busy ? "保存中..." : "個別台データを保存"}</button>
                <Status s={kbStatus} />
              </div>

              <div style={S.card}>
                <div style={S.h}>④ 機種名の照合（民レポ × アナスロ）</div>
                <div style={S.note}>同じ日の民レポとアナスロを、台数と平均差枚（誤差3%以内）で突き合わせます。名前が違うだけの同じ機種は「同じ機種として登録」を押すと、以後は自動で合わせます。バラエティ台は台番号で自動照合済みです。</div>
                {!bothDates.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>民レポとアナスロが両方そろった日がまだありません。</div> : (
                  <>
                    <select value={recDateEff} onChange={(e) => setRecDate(e.target.value)} style={{ ...S.input, marginBottom: 10 }}>
                      {[...bothDates].reverse().map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    {recResult && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
                        <div style={{ color: "#9ece6a" }}>一致：{recResult.matched.length - recResult.countMismatch.length}機種</div>
                        {recResult.suggestions.map((s) => (
                          <div key={s.minrepoName} style={S.row}>
                            <span>民レポ「{s.minrepoName}」⇔ アナスロ「{s.anasloName}」<span style={{ color: "#5a6272" }}>（{s.count}台・平均{fmtSigned(s.mAvg)} / {fmtSigned(s.aAvg)}）</span></span>
                            <button style={{ ...S.ghost, color: "#9ece6a", borderColor: "#2f4a2a", flexShrink: 0 }} onClick={() => acceptAlias(s.anasloName, s.minrepoName)}>同じ機種として登録</button>
                          </div>
                        ))}
                        {recResult.countMismatch.map((x, i) => (
                          <div key={`${x.key}-${i}`} style={{ ...S.row, color: "#e8b34c", display: "block" }}>
                            台数が違う：「{x.name}」民レポ{x.mCount}台 / アナスロ{x.aCount}台
                            {x.comboWith ? <div style={{ color: "#9ece6a", marginTop: 2 }}>→ 民レポの「{x.comboWith.name}」（{x.comboWith.count}台）と合わせると一致します。アナスロが2機種を1つの名前でまとめています。「{x.comboWith.name}」の個別台データ（③）を一度貼ると台番号で分けられます。</div>
                              : <div style={{ color: "#8b93a3", marginTop: 2 }}>→ アナスロの台番号：<span className="mono">{x.nos.join(", ")}</span>{x.idle.length > 0 && `（稼働なし：${x.idle.join(", ")}）`}。下の履歴で、いつから合わなくなったか（台番号の増減）を確認できます。</div>}
                          </div>
                        ))}
                        {recResult.varietyConflicts.length > 0 && (
                          <div style={{ color: "#8b93a3" }}>同じ台番号で機種名が違う台（自動では同じ機種にしていません）：
                            {recResult.varietyConflicts.map((v) => <div key={v.no} className="mono" style={{ fontSize: 11 }}>・{v.no}番：民レポ「{v.minrepoName}」／アナスロ「{v.anasloName}」{v.sameData ? "（数字は一致）" : "（数字も違う＝台移動の反映日のずれか日付の取り違え）"}</div>)}
                          </div>
                        )}
                        {recResult.minrepoOnly.length > 0 && <div style={{ color: "#e5697a" }}>アナスロに見つからない：{recResult.minrepoOnly.map((r) => r.name + (r.no ? `(${r.no})` : "")).join("、")}</div>}
                        {recResult.anasloOnly.length > 0 && <div style={{ color: "#e5697a" }}>民レポに見つからない：{recResult.anasloOnly.map((g) => `${g.name}(${g.count}台)`).join("、")}</div>}
                      </div>
                    )}
                  </>
                )}
                {countHistory && countHistory.length > 0 && (
                  <Collapse title={`📅 台数が合わない日の履歴（全期間・${countHistory.length}機種）`} defaultOpen>
                    <div style={S.note}>機種ごとに、民レポとアナスロで台数が合わなかった期間をまとめています。期間の切れ目で台番号が増えた・減った時は「＋／−」で表示します（新台入れ替えや台移動のタイミングの目安）。</div>
                    <div className="scrollbar" style={{ maxHeight: 460, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                      {countHistory.map((h) => (
                        <div key={h.key} style={{ background: "#12161d", border: "1px solid #3a3320", borderRadius: 6, padding: "8px 10px", fontSize: 12 }}>
                          <div style={{ fontWeight: 700, color: "#e8b34c" }}>{h.name}</div>
                          <div className="mono" style={{ color: "#8b93a3", fontSize: 11, marginTop: 2 }}>合わない日：{h.badDays}日（最初 {md(h.first)}・最後 {md(h.last)}）</div>
                          {h.comboWith && <div style={{ color: "#9ece6a", fontSize: 11, marginTop: 2 }}>→ 民レポの「{h.comboWith.name}」（{h.comboWith.count}台）と合わせると一致。その個別台データ（③）を一度貼ると解決します。</div>}
                          <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                            {h.runs.map((r, i) => (
                              <div key={i} className="mono" style={{ fontSize: 11, color: r.ok ? "#5a6272" : "#c7cbd4", lineHeight: 1.5 }}>
                                {md(r.from)}{r.to !== r.from ? `〜${md(r.to)}` : ""}（{r.n}日）
                                {r.ok ? "　一致" : <>　民レポ{r.mCount}台／アナスロ<b style={{ color: "#e8b34c" }}>{r.aCount}台</b></>}
                                {!r.ok && (r.added.length > 0 || r.removed.length > 0) && (
                                  <span style={{ color: "#7aa2f7" }}>　台番号{r.added.length > 0 ? ` ＋${r.added.join(",")}` : ""}{r.removed.length > 0 ? ` −${r.removed.join(",")}` : ""}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Collapse>
                )}
                {countHistory && countHistory.length === 0 && bothDates.length > 0 && <div style={{ fontSize: 12, color: "#9ece6a", margin: "6px 0" }}>全期間で、民レポとアナスロの台数はすべて合っています。</div>}
                <Collapse title={`登録済みの別名（${Object.keys(aliases).length}）・台番号の対応（${Object.keys(noModel).length}）・G数の種類（${Object.keys(gtypes).length}）`}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                    {Object.entries(aliases).map(([k, v]) => (
                      <div key={k} style={S.row}><span style={{ color: !namesSimilar(k, v) ? "#e5697a" : undefined }}>{!namesSimilar(k, v) && "⚠ "}別名：{k} → {v}</span><button style={S.ghost} onClick={async () => { const prev = kvRef.current[KEYS.aliases]; const r = await commitKV(KEYS.aliases, (p) => { const n = { ...p }; delete n[k]; return n; }); if (r.ok) pushUndo({ label: `別名「${k}」を削除`, kind: "kv", key: KEYS.aliases, prev }); }}><Trash2 size={11} /></button></div>
                    ))}
                    {Object.entries(noModel).map(([no, v]) => (
                      <div key={no} style={S.row}><span>台番号{no}：アナスロ「{v.anasloName}」→「{v.model}」（{v.since}〜）</span><button style={S.ghost} onClick={async () => { const prev = kvRef.current[KEYS.noModel]; const r = await commitKV(KEYS.noModel, (p) => { const n = { ...p }; delete n[no]; return n; }); if (r.ok) pushUndo({ label: `台番号${no}の対応を削除`, kind: "kv", key: KEYS.noModel, prev }); }}><Trash2 size={11} /></button></div>
                    ))}
                    {Object.entries(gtypes).map(([k, e]) => (
                      <div key={k} style={{ ...S.row, color: "#8b93a3" }}>{displayNameOf[k] || k}：{gtypeOfEntry(e) === "normal" ? "通常時G数（上限3900）" : gtypeOfEntry(e) === "total" ? "総回転数（上限8000）" : "未判定"}<span className="mono" style={{ color: "#5a6272" }}>通常時判定{e.normal}日・総回転判定{e.total}日・直近比{e.lastRatio}</span></div>
                    ))}
                  </div>
                </Collapse>
              </div>

              <div style={{ ...S.card, borderColor: driftProblems.some(([, c]) => c.level === "bad") ? "#7a3038" : "#2a323f" }}>
                <div style={S.h}>⑤ 民レポとアナスロのずれチェック</div>
                <div style={S.note}>同じ日の民レポとアナスロを、機種ごと（バラエティは台番号ごと）の平均差枚で突き合わせます。同じ日のデータなら1台あたりのずれは数十枚以内です。ずれが大きい日は、どちらかの日付を間違えて貼った可能性があります。前後7日の民レポとも比べて、ぴったり合う日があれば表示します。</div>
                {!driftChecks || !bothDates.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>民レポとアナスロが両方そろった日がまだありません。</div> : (
                  <>
                    <div style={{ fontSize: 12, marginBottom: 8, color: driftProblems.length ? "#e8b34c" : "#9ece6a" }}>
                      {Object.keys(driftChecks).length}日分チェック：{driftProblems.length ? `ずれている日が${driftProblems.length}日あります` : "すべて一致しています"}
                      {onlyOneSide.length > 0 && <span style={{ color: "#8b93a3" }}>　（片方しか入っていない日：{onlyOneSide.length}日）</span>}
                    </div>
                    <div className="scrollbar" style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                      {driftProblems.map(([d, c]) => (
                        <div key={d} style={{ background: "#12161d", border: `1px solid ${c.level === "bad" ? "#7a3038" : "#5a4a20"}`, borderRadius: 6, padding: "8px 10px", fontSize: 12 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <span><span style={{ color: c.level === "bad" ? "#e5697a" : "#e8b34c", fontWeight: 700 }}>{c.level === "bad" ? "⚠ 大きくずれ" : "△ 少しずれ"}</span>　<span className="mono">{d}（{WD[weekdayOf(d)]}）</span></span>
                            <button style={S.ghost} onClick={() => { loadOvrDate(d); loadAnaDate(d); window.scrollTo({ top: 0, behavior: "smooth" }); }}>入力欄に読み込む</button>
                          </div>
                          <div className="mono" style={{ color: "#8b93a3", marginTop: 4, lineHeight: 1.6 }}>
                            1台あたり平均 <b style={{ color: c.level === "bad" ? "#e5697a" : "#e8b34c" }}>{Math.round(c.err).toLocaleString()}枚</b> のずれ<br />
                            総差枚 民レポ {fmtSigned(c.mTotal)}{c.hidden > 0 ? "（マイナス非表示あり）" : ""} ／ アナスロ {fmtSigned(c.aTotal)}（差 {fmtSigned(c.diff)}）<br />
                            台数 民レポ {c.mCount}台 ／ アナスロ {c.aCount}台
                          </div>
                          {c.better && <div style={{ marginTop: 4, color: "#9ece6a" }}>→ このアナスロは <b className="mono">{c.better.date}</b> の民レポとぴったり合います（1台あたり{Math.round(c.better.err)}枚）。アナスロの日付を間違えて貼った可能性が高いです。</div>}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <Collapse title={`登録済みの日付（${new Set([...ovrDates, ...rawDates]).size}日${noDataSet.size ? `・データなし${noDataSet.size}日` : ""}）`} defaultOpen>
                <div className="scrollbar" style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
                  {Array.from(new Set([...ovrDates, ...rawDates, ...noDataSet])).sort().reverse().map((d) => {
                    if (noDataSet.has(d) && !ovr[d] && !raw[d]) return <div key={d} style={{ ...S.row, color: "#e5697a" }}><span className="mono">{d}　📭 データなし</span></div>;
                    const ndBadge = noDataSet.has(d) ? <span style={{ marginLeft: 6, color: "#e5697a" }}>📭台ごとのデータなし</span> : null;
                    const rows = raw[d] ? unpackDay(raw[d]) : [];
                    const man = rows.filter((r) => r.src === "m").length;
                    return (
                      <div key={d} style={S.row}>
                        <span style={{ cursor: "pointer" }} onClick={() => { loadOvrDate(d); loadAnaDate(d); }} title="クリックで入力欄に読み込み">
                          <span className="mono">{d}</span>
                          {eventsOn(d).length > 0 && <span style={{ marginLeft: 6, color: isStrong(d) ? "#e5484d" : "#f2d24b" }}>{eventsOn(d).join("、")}</span>}
                          <span style={{ marginLeft: 6, color: ovr[d] ? "#9ece6a" : "#e5697a" }}>民レポ{ovr[d] ? "〇" : "未"}</span>
                          <span style={{ marginLeft: 6, color: rows.length - man ? "#9ece6a" : "#e5697a" }}>アナスロ{rows.length - man ? "〇" : "未"}</span>
                          {man > 0 && <span style={{ marginLeft: 6, color: "#bb9af7" }}>代用{man}台</span>}
                          {(() => { const miss = rows.some(isBlankRow) ? classifyBlankRows(rows.map((x) => ({ ...x, em: effectiveModelName(x, noModel) })), ovr[d], resolve).filter((x) => x.missing).length : 0; return miss ? <span style={{ marginLeft: 6, color: "#e8b34c" }}>アナスロ欠け{miss}台</span> : null; })()}
                          {(() => { const ng = rows.filter(isNoGRow).length; return ng ? <span style={{ marginLeft: 6, color: "#e8b34c" }}>G数なし{ng}台</span> : null; })()}
                          {ndBadge}
                          {driftChecks && driftChecks[d] && (driftChecks[d].level === "bad" || driftChecks[d].level === "warn") && <span style={{ marginLeft: 6, color: driftChecks[d].level === "bad" ? "#e5697a" : "#e8b34c", fontWeight: 700 }}>⚠ずれ</span>}
                        </span>
                        <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          {ovr[d] && <button style={S.ghost} onClick={() => deleteDate("ovr", d)}>民レポ削除</button>}
                          {raw[d] && <button style={S.ghost} onClick={() => deleteDate("raw", d)}>アナスロ削除</button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Collapse>

              <div className="grid2">
                <div style={S.card}>
                  <div style={S.h}>📅 イベント登録</div>
                  <div style={S.note}>過去・未来どの日付でも登録できます。同じ日に複数登録できます。イベントを登録していない日は自動で「イベント無し（通常日）」として扱います。</div>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    <input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} style={S.input} />
                    <input list="event-names" value={evName} onChange={(e) => setEvName(e.target.value)} placeholder="イベント名" style={{ ...S.input, flex: "1 1 120px" }} />
                    <button onClick={addEvent} style={S.btn("#7aa2f7")}>登録</button>
                  </div>
                  <div style={{ fontSize: 11, color: "#8b93a3", margin: "2px 0 4px" }}>この日の対象機種（任意・3×3のように毎回違う機種の時）</div>
                  <ModelChips options={modelOptions} resolve={resolve} names={evTargets} onAdd={(n) => setEvTargets((l) => addUniqueName(l, n))} onRemove={(n) => setEvTargets((l) => l.filter((x) => x !== n))} />
                  {evName.trim() && (eventTargets[evName.trim()] || []).length > 0 && <div style={{ fontSize: 11, color: "#e8b34c", marginTop: 4 }}>「{evName.trim()}」のいつもの対象機種：{eventTargets[evName.trim()].join("、")}（自動で対象）</div>}
                  <Status s={evStatus} />
                  <div style={{ fontSize: 11, color: "#5a6272", margin: "10px 0 4px" }}>登録済み（イベント名を押すと、その日の対象機種を編集できます）</div>
                  <div className="scrollbar" style={{ maxHeight: 340, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                    {Object.keys(dateEvent).sort().reverse().map((d) => (
                      <div key={d} style={{ ...S.row, flexDirection: "column", alignItems: "stretch" }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <span className="mono" style={{ color: "#7aa2f7" }}>{d}</span>
                          <span style={{ display: "flex", flexWrap: "wrap", gap: 4, flex: 1 }}>
                            {splitNames(dateEvent[d]).map((n) => {
                              const dayT = ((dateEventTargets[d] || {})[n] || []).length;
                              const fixT = (eventTargets[n] || []).length;
                              const editing = editTarget && editTarget.date === d && editTarget.name === n;
                              return (
                                <span key={n} style={{ background: editing ? "#2a2416" : "#1b212b", borderRadius: 4, padding: "1px 6px", display: "inline-flex", gap: 4, alignItems: "center" }}>
                                  <span style={{ cursor: "pointer" }} onClick={() => setEditTarget(editing ? null : { date: d, name: n })}>{n}{dayT + fixT > 0 && <span style={{ color: "#e8b34c" }}> 🎯{dayT + fixT}</span>}</span>
                                  <button onClick={() => removeEvent(d, n)} style={{ background: "none", border: "none", color: "#5a6272", cursor: "pointer", padding: 0 }}><X size={10} /></button>
                                </span>
                              );
                            })}
                          </span>
                        </div>
                        {editTarget && editTarget.date === d && splitNames(dateEvent[d]).includes(editTarget.name) && (
                          <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px dashed #2a323f" }}>
                            <div style={{ fontSize: 11, color: "#8b93a3", marginBottom: 4 }}>{d}「{editTarget.name}」のその日の対象機種</div>
                            <ModelChips options={modelOptions} resolve={resolve} names={(dateEventTargets[d] || {})[editTarget.name] || []} onAdd={(n) => setDateTargets(d, editTarget.name, (l) => addUniqueName(l, n))} onRemove={(n) => setDateTargets(d, editTarget.name, (l) => l.filter((x) => x !== n))} />
                            {(eventTargets[editTarget.name] || []).length > 0 && <div style={{ fontSize: 11, color: "#e8b34c", marginTop: 4 }}>＋いつもの対象機種：{eventTargets[editTarget.name].join("、")}</div>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div style={S.card}>
                  <div style={S.h}>⭐ 強いイベント／準イベント</div>
                  <div style={S.note}>イベント名で登録します（日付ごとの登録は不要）。分類はデータが貯まって実測してから決めるのがおすすめです。</div>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    <input list="event-names" value={tierName} onChange={(e) => setTierName(e.target.value)} placeholder="イベント名" style={{ ...S.input, flex: "1 1 120px" }} />
                    <button onClick={() => addTier(KEYS.strong)} style={S.btn("#e5484d")}>強い</button>
                    <button onClick={() => addTier(KEYS.semi)} style={S.btn("#9ece6a")}>準</button>
                  </div>
                  {kv[KEYS.strong].map((s) => <div key={`s-${s.name}`} style={{ ...S.row, marginBottom: 4 }}><span><Star size={10} color="#e5484d" fill="#e5484d" /> {s.name}</span><button style={S.ghost} onClick={() => removeTier(KEYS.strong, s.name)}><Trash2 size={11} /></button></div>)}
                  {kv[KEYS.semi].map((s) => <div key={`m-${s.name}`} style={{ ...S.row, marginBottom: 4 }}><span><Flag size={10} color="#9ece6a" /> {s.name}</span><button style={S.ghost} onClick={() => removeTier(KEYS.semi, s.name)}><Trash2 size={11} /></button></div>)}
                  <div style={{ ...S.h, marginTop: 14 }}>🚫 店休日</div>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                    <input type="date" value={closedDate} onChange={(e) => setClosedDate(e.target.value)} style={{ ...S.input, flex: 1 }} />
                    <button onClick={addClosed} style={S.btn("#3a4150", "#e7e9ee")}>登録</button>
                  </div>
                  {[...kv[KEYS.closed]].sort((a, b) => b.date.localeCompare(a.date)).map((c) => <div key={c.date} style={{ ...S.row, marginBottom: 4 }}><span className="mono">{c.date}　休</span><button style={S.ghost} onClick={() => removeClosed(c.date)}><Trash2 size={11} /></button></div>)}
                  <div style={{ ...S.h, marginTop: 14 }}>📭 データなしの日</div>
                  <div style={{ ...S.note, marginBottom: 6 }}>お店は営業していたのに、民レポ・アナスロのデータが取れない日（サイトの障害など）。店休日とは違い、この日をまたいで「前日→翌日」をつなげないので、予想が間違って学習されません。連続した日は「〜」で期間をまとめて登録できます。あとからデータを保存すると、印は自動で外れます。</div>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <input type="date" value={noDataFrom} onChange={(e) => setNoDataFrom(e.target.value)} style={{ ...S.input, flex: "1 1 120px" }} />
                    <span style={{ fontSize: 11, color: "#5a6272" }}>〜</span>
                    <input type="date" value={noDataTo} onChange={(e) => setNoDataTo(e.target.value)} style={{ ...S.input, flex: "1 1 120px" }} />
                    <button onClick={addNoData} style={S.btn("#7a3038", "#e7e9ee")}>登録</button>
                  </div>
                  <Status s={noDataStatus} />
                  {[...(kv[KEYS.noData] || [])].sort((a, b) => b.date.localeCompare(a.date)).map((c) => <div key={c.date} style={{ ...S.row, marginBottom: 4, marginTop: 4 }}><span className="mono">{c.date}　<span style={{ color: "#e5697a" }}>データなし</span></span><button style={S.ghost} onClick={() => removeNoData(c.date)}><Trash2 size={11} /></button></div>)}
                </div>
              </div>

              <div style={S.card}>
                <div style={S.h}>🎯 いつも同じ対象機種のイベント</div>
                <div style={S.note}>「このイベントはこの機種」と決まっているイベントは、ここでイベント名に対象機種を1回登録すれば、そのイベントの日は毎回自動で対象になります。毎回違う機種のイベント（3×3など）は、📅イベント登録の方で日付ごとに入れてください。</div>
                <input list="event-names" value={fixedEvName} onChange={(e) => setFixedEvName(e.target.value)} placeholder="イベント名を入力（または選択）" style={{ ...S.input, width: "100%", marginBottom: 8 }} />
                {fixedEvName.trim() && (
                  <div style={{ marginBottom: 10 }}>
                    <ModelChips options={modelOptions} resolve={resolve} names={eventTargets[fixedEvName.trim()] || []} onAdd={(n) => setFixedTargets(fixedEvName.trim(), (l) => addUniqueName(l, n))} onRemove={(n) => setFixedTargets(fixedEvName.trim(), (l) => l.filter((x) => x !== n))} />
                  </div>
                )}
                {Object.keys(eventTargets).sort().map((E) => (
                  <div key={E} style={{ ...S.row, marginBottom: 4, cursor: "pointer" }} onClick={() => setFixedEvName(E)}>
                    <span><b>{E}</b>　<span style={{ color: "#e8b34c" }}>🎯 {eventTargets[E].join("、")}</span></span>
                  </div>
                ))}
              </div>

              <div style={S.card}>
                <div style={S.h}>⭐ 店のオススメ機種（1週間ごと・月曜から日曜）</div>
                <div style={S.note}>店で見たその週のオススメ機種を登録します（何機種でも）。見通しに⭐で表示し、ピックアップの学習パターン「店のオススメ機種」にも入ります。日付を選ぶと、その日を含む週（月曜始まり）に登録されます。※「よく回されている週の機種は勝率が上がる」は、前日までのデータだけで確かめ直すと +1ポイント前後（前半+0.6／後半+2.0）と小さめでした（11/6に再検証）。</div>
                <input type="date" value={recWeekDate} onChange={(e) => setRecWeekDate(e.target.value || todayStr())} style={{ ...S.input, marginBottom: 6 }} />
                <div style={{ fontSize: 12, color: "#c7cbd4", marginBottom: 8 }}>{md(recWeek)}（月）〜{md(addDays(recWeek, 6))}（日）の週</div>
                <div style={{ border: "1px solid #2a323f", borderRadius: 8, padding: "8px 8px 4px", marginBottom: 10 }}>
                  <div style={{ fontSize: 13, color: "#e7e9ee", marginBottom: 4 }}>🔮 今週のおすすめ予想（データから）</div>
                  <div style={{ fontSize: 11, color: "#8b93a3", lineHeight: 1.6, marginBottom: 6 }}>この週（月曜から、データが入っている{recPredict.days}日分）に、機種の直近30日（中央値）よりよく回されている順です。上位20%に🔄。月曜だけで見ても、上位20%の機種は残りの火〜日に勝率が直近30日より約+3pt高めでした（25週）。🔁は2週前の週によく回されていた機種で、今週も+2pt前後高めでした（31週）。イベント対象の日（🎯）と強い日はイベントで回されるので計算から外しています。店で見て確かめたら <b style={{ color: "#9ece6a" }}>✓</b> を押すと「オススメ確定」になります（もう一度押すと取り消し）。✓のデータがたまると、どの見方がオススメを当てるか確かめられます。</div>
                  {recPredict.list.length === 0 && <div style={{ fontSize: 12, color: "#5a6272", padding: "4px 0 8px" }}>この週のデータがまだありません（月曜の分が入ると出ます）。</div>}
                  {(recShowAll ? recPredict.list : recPredict.list.filter((x, i) => i < 8 || x.registered)).map((x, i) => (
                    <div key={x.key} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 0", borderTop: i ? "1px solid #1f2630" : "none" }}>
                      <span className="mono" style={{ width: 18, color: "#5a6272", fontSize: 11 }}>{i + 1}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: x.registered ? "#f2d24b" : "#c7cbd4", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.registered ? "⭐ " : ""}{x.name}</div>
                        <div style={{ fontSize: 11, color: "#8b93a3" }}>
                          {x.pct === null ? <span>計算できる日なし</span> : <span style={{ color: x.hot ? "#f2a541" : x.pct >= 0 ? "#c7cbd4" : "#5a6272" }}>{x.hot ? "🔄 " : ""}直近30日より{x.pct >= 0 ? "+" : ""}{Math.round(x.pct * 100)}%</span>}
                          <span>（{x.n}日分）</span>
                          {x.rot2 && <span style={{ color: "#bb9af7" }}>　🔁2週前候補</span>}
                          {x.events.length > 0 && <span style={{ color: "#7aa2f7" }}>　{x.events.join("・")}</span>}
                        </div>
                      </div>
                      <button aria-label={`${x.name}をオススメ確定`} onClick={() => setWeekRec(recWeek, (l) => x.registered ? l.filter((n) => resolve(n) !== x.key) : addUniqueName(l, x.name))}
                        style={{ width: 40, height: 34, borderRadius: 8, border: `1px solid ${x.registered ? "#9ece6a" : "#3a4150"}`, background: x.registered ? "#9ece6a" : "transparent", color: x.registered ? "#12161d" : "#5a6272", fontSize: 18, fontWeight: 700, flexShrink: 0 }}>✓</button>
                    </div>
                  ))}
                  {recPredict.list.length > 8 && <button onClick={() => setRecShowAll((v) => !v)} style={{ ...S.ghost, width: "100%", fontSize: 11, margin: "4px 0" }}>{recShowAll ? "上位8機種だけ表示" : `全${recPredict.list.length}機種を表示`}</button>}
                </div>
                <div style={{ fontSize: 11, color: "#8b93a3", marginBottom: 4 }}>一覧にない機種は、ここから追加できます：</div>
                <ModelChips icon="⭐" options={modelOptions} resolve={resolve} names={weekRecMap[recWeek] || []} onAdd={(n) => setWeekRec(recWeek, (l) => addUniqueName(l, n))} onRemove={(n) => setWeekRec(recWeek, (l) => l.filter((x) => x !== n))} />
                <Status s={recStatus} />
                {Object.keys(weekRecMap).filter((w) => (weekRecMap[w] || []).length).sort().reverse().slice(0, 8).map((w) => (
                  <div key={w} style={{ ...S.row, marginBottom: 4, marginTop: 4, cursor: "pointer" }} onClick={() => setRecWeekDate(w)}>
                    <span style={{ fontSize: 12 }}><span className="mono">{md(w)}〜{md(addDays(w, 6))}</span>　<span style={{ color: "#f2d24b" }}>⭐ {weekRecMap[w].join("、")}</span></span>
                  </div>
                ))}
              </div>

              <div style={S.card}>
                <div style={S.h}>📤 エクスポート／インポート</div>
                <div style={S.note}>全データを1つのJSONファイルに書き出します（バックテスト用にもこのファイルを使います）。インポートは別端末への移行・復元用です。</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button onClick={handleExport} style={S.btn("#7aa2f7")}>エクスポート（ダウンロード）</button>
                  <label style={{ ...S.btn("#3a4150", "#e7e9ee"), display: "inline-block" }}>
                    インポート<input type="file" accept="application/json,.json" style={{ display: "none" }} onChange={(e) => { handleImport(e.target.files && e.target.files[0]); e.target.value = ""; }} />
                  </label>
                </div>
                <Status s={importStatus} />
              </div>

              <button onClick={() => { setUnlocked(false); setPin(""); }} style={{ ...S.ghost, width: "100%", padding: 9, display: "flex", justifyContent: "center", gap: 6, alignItems: "center" }}><Lock size={12} /> ロックする</button>
            </>
          )}
        </div>
      )}

      {/* =================================================================== 全体データ */}
      {viewMode === "overall" && (
        <div style={{ maxWidth: 900 }}>
          {!ovrDates.length && !rawDates.length && (
            <div style={S.card}>
              <div style={S.h}>まだデータがありません</div>
              <div style={S.note}>「🔧 共通設定」で暗証番号を解除し、民レポとアナスロを貼り付けてください。機種ごとのページは「ページ追加」で作り、正式名称（機種名）を登録すると自動でデータが入ります。</div>
            </div>
          )}
          {ovrDates.length >= 10 && (
            <div style={S.card}>
              <div style={S.h}>🔮 今日の見通し（機種が強くなる日・弱くなる日）</div>
              <div style={S.note}>10/16の全データ分析で、本店は「どの台か」より「どの日にどの機種か」で結果が決まると分かったため、その日の条件から機種ごとの見通しを出します。数字は民レポの過去データから毎回計算します（データが増えると自動で更新）。台ごとのピックアップは各機種ページにそのまま残っています。</div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
                <input type="date" value={effOutlookDate} onChange={(e) => setOutlookDate(e.target.value)} style={{ ...S.input, width: 170 }} />
                {outlookDate && <button onClick={() => setOutlookDate("")} style={chipBtn(false)}>次の営業日に戻す</button>}
                <span style={{ fontSize: 12, color: "#c7cbd4" }}>（{WD[weekdayOf(effOutlookDate)]}）{eventsOn(effOutlookDate).length ? <span style={{ color: isStrong(effOutlookDate) ? "#e5484d" : "#f2d24b" }}>{eventsOn(effOutlookDate).join("、")}</span> : <span style={{ color: "#5a6272" }}>イベント未登録</span>}</span>
              </div>
              {closedSet.has(effOutlookDate) && <div style={{ fontSize: 12, color: "#e5697a", marginBottom: 8 }}>この日は店休日です。</div>}
              {!eventsOn(effOutlookDate).length && <div style={{ fontSize: 11, color: "#8b93a3", marginBottom: 8 }}>※イベントがある日は、先に「共通設定」でその日のイベント（と対象機種）を登録すると見通しに反映されます。</div>}
              {newMachineOutlook && newMachineOutlook.status === "open" && (
                <div style={{ background: "#2a1f0e", border: "1px solid #f2a541", borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                  <div style={{ fontSize: 14 }}><b style={{ color: "#f2a541" }}>🆕 新台（{newMachineOutlook.slots.length}台）</b>　<span style={{ color: GRADE_COLORS.SS, fontWeight: 700 }}>SS</span>　見通し <b>70%</b></div>
                  <div className="mono" style={{ color: "#f2d24b", wordBreak: "break-all" }}>{newMachineOutlook.ranges}</div>
                  <div style={{ fontSize: 11, color: "#8b93a3" }}>{md(newMachineOutlook.replaceDate)}入れ替えで消えた台番。過去5回の初日は勝率65〜76%（ほかの台36〜53%）。新台開放の日は、下の1位の機種より新台を優先してください（学習モデルの外の上乗せ）。</div>
                </div>
              )}
              {!outlook ? <div style={{ fontSize: 12, color: "#5a6272" }}>民レポが10日分以上たまると表示されます。</div> : (
                <>
                  {outlook.store.level && (
                    <div style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                      <b>🏪 店の直近3日（〜{md(outlook.lastDate)}）</b>：1台平均 <span className="mono" style={{ color: (outlook.store.l3 ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(outlook.store.l3)}</span>
                      {outlook.store.level === "hi" && <span style={{ color: "#e5697a" }}>　出ている（上位25%）→ 締めやすい</span>}
                      {outlook.store.level === "lo" && <span style={{ color: "#9ece6a" }}>　出ていない（下位25%）→ 返しやすい</span>}
                      {outlook.store.level === "mid" && <span style={{ color: "#8b93a3" }}>　普通</span>}
                      <div style={{ fontSize: 11, color: "#8b93a3" }}>過去の翌日の店平均：上位25%のあと <span className="mono">{fmtSigned(outlook.store.nextHi)}</span>（{outlook.store.nHi}回）／下位25%のあと <span className="mono">{fmtSigned(outlook.store.nextLo)}</span>（{outlook.store.nLo}回）</div>
                    </div>
                  )}
                  {outlook.newMachine && outlook.events.some((e) => e.includes("新台")) && (
                    <div style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                      <b>🆕 新台の導入日</b>：過去{outlook.newMachine.models}機種の導入日は勝率 <b>{Math.round(outlook.newMachine.rate * 100)}%</b>・平均 <span className="mono">{fmtSigned(outlook.newMachine.avg)}</span>。翌日は勝率{outlook.newMachine.nextRate !== null ? Math.round(outlook.newMachine.nextRate * 100) : "―"}%に下がります（強いのは導入日だけ）。
                    </div>
                  )}
                  {outlook.ss && (outlook.ss.zen1 || outlook.ss.akk) && (
                    <div style={{ background: "#12161d", border: `1px solid ${GRADE_COLORS.SS}`, borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                      <b style={{ color: "#b197fc" }}>SS（別格）</b>
                      {outlook.ss.zen1 && <div>🔥8のつく日の全台系率1位：<b style={{ color: "#f2d24b" }}>{displayNameOf[outlook.ss.zen1] || outlook.ss.zen1Name}</b><span style={{ fontSize: 11, color: "#8b93a3" }}>（前日までのデータで選ぶと18回で勝率67.5%・全台系9回）</span></div>}
                      {outlook.ss.akk && <div>🔑アクキー×マイジャグラー<span style={{ fontSize: 11, color: "#8b93a3" }}>（過去6回、270台中199勝＝73.7%、6回とも48%以上）</span></div>}
                    </div>
                  )}
                  {outlook.notes && outlook.notes.length > 0 && (
                    <div style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "6px 10px", marginBottom: 8, fontSize: 11, lineHeight: 1.7 }}>
                      {outlook.notes.map((n) => <div key={n.t} style={{ color: n.c }}>{n.t}</div>)}
                      <div style={{ color: "#5a6272" }}>店全体の勝率の参考（ランクとは別）。</div>
                    </div>
                  )}
                  {outlook.zorome && (
                    <div style={{ background: "#12161d", border: "1px solid #7aa2f7", borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                      <b style={{ color: "#7aa2f7" }}>🎲 ゾロ目の日（勇者たまピー）</b>：勇者たまピーは毎月のゾロ目の日（6/6〜11/11）。過去6回はジャグラー系が上がりました（ジャグラーガールズ+20pt・SUミラクル+18pt・ミスター+11pt・ファンキー+10pt、機種のいつもとの差）。全台系は1日1.8機種（くじ引きの約4倍）。{outlook.events.some((e) => e.includes("勇者たまピー")) ? "" : "※この日はまだイベントに登録されていません。"}
                    </div>
                  )}
                  {outlook.shuyakuHistory.map((h) => (
                    <div key={h.event} style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "8px 10px", marginBottom: 8, fontSize: 12, lineHeight: 1.6 }}>
                      {h.jug && h.jug.n >= 5 && Math.abs(h.jug.diff) >= 0.05 && (
                        <div style={{ marginBottom: 6, paddingBottom: 6, borderBottom: "1px solid #2a323f" }}>
                          <b style={{ color: h.jug.diff > 0 ? "#9ece6a" : "#e5697a" }}>🎰 「{h.event}」は{h.jug.diff > 0 ? "ジャグラーの日" : "ジャグラーを締める日"}</b>
                          <div style={{ fontSize: 11, color: "#8b93a3" }}>過去{h.jug.n}回（強い日と重なった回を除く）のジャグラーの勝率 {Math.round(h.jug.rate * 100)}%、ほかの普通の日 {Math.round(h.jug.other * 100)}%（{h.jug.diff > 0 ? "+" : ""}{(h.jug.diff * 100).toFixed(1)}pt）。見通しの数字にはもう入っています。</div>
                        </div>
                      )}
                      {h.event.includes("玉ピーカード") && <div style={{ marginBottom: 6, paddingBottom: 6, borderBottom: "1px solid #2a323f", fontSize: 11, color: "#e8b34c" }}>📉 玉ピーカードの日は、前日に出た台がはっきり下げられます（同じ機種の中で −3.6pt、12/15解析）。前3日に凹んでいる台を選んでください。</div>}
                      {h.zen && h.zen.days >= 3 && h.zen.list.length > 0 && (
                        <div style={{ marginBottom: 6, paddingBottom: 6, borderBottom: "1px solid #2a323f" }}>
                          <b style={{ color: "#f2a541" }}>🔥 「{h.event}」で全台系になりやすい機種</b>
                          <div style={{ fontSize: 13 }}>{h.zen.list.map((x, i) => <span key={x.key} style={{ marginRight: 10, display: "inline-block" }}>{i + 1}. <b style={{ color: "#f2d24b" }}>{displayNameOf[x.key] || x.name}</b> <span className="mono" style={{ color: "#c7cbd4" }}>{x.zen}/{x.n}回</span></span>)}</div>
                          <div style={{ fontSize: 11, color: "#8b93a3" }}>全台系＝{ZEN_MIN_N}台以上・8割以上が勝ち・平均+{ZEN_MIN_AVG}枚以上。{h.event.includes("8のつく日") ? "12/15の検証（前日までで予想）：8のつく日にこの1位を選ぶと勝率69%・全台系50%（18回、前半後半とも効く）。" : "参考（8のつく日以外は、見通しの順位とほぼ同じくらいしか当たっていません）。"}全台系はループせず、イベントごとにお気に入りの機種が決まっている形です。</div>
                        </div>
                      )}
                      <b>👑 「{h.event}」の過去の主役機種</b><span style={{ fontSize: 11, color: "#8b93a3" }}>（{SHUYAKU_MIN_N}台以上・8割以上が勝ち・平均+{SHUYAKU_MIN_AVG}枚以上）</span>
                      {h.days.length === 0 ? <div style={{ color: "#5a6272" }}>このイベントの過去の民レポはまだありません。</div> : h.days.slice(0, 8).map((x) => (
                        <div key={x.date} className="mono" style={{ fontSize: 11 }}>
                          <span style={{ color: "#8b93a3" }}>{md(x.date)}</span>　{x.list.length ? x.list.map((s) => <span key={s.key} style={{ marginRight: 8, color: "#f2d24b" }}>{s.name} {s.wins}/{s.total}台 {fmtSigned(s.avg)}</span>) : <span style={{ color: "#5a6272" }}>主役なし</span>}
                        </div>
                      ))}
                      {h.days.length > 8 && <div style={{ fontSize: 11, color: "#5a6272" }}>ほか{h.days.length - 8}回（主役あり{h.days.slice(8).filter((x) => x.list.length).length}回）</div>}
                    </div>
                  ))}
                  <div style={{ fontSize: 11, color: "#8b93a3", margin: "4px 0 6px", lineHeight: 1.6 }}>⭐店のオススメ：{outlook.rec.registered ? `この週は${outlook.rec.registered}機種を登録済み` : "この週はまだ登録なし（共通設定で登録）"}。見通しに{outlook.rec.lift >= 0 ? "+" : ""}{(outlook.rec.lift * 100).toFixed(1)}%（{outlook.rec.measured === null ? "まだ登録の実績が無いので10/28の分析値+5%" : `登録した週の実績${outlook.rec.measured >= 0 ? "+" : ""}${(outlook.rec.measured * 100).toFixed(1)}%・${outlook.rec.days}機種日を反映`}）。⚡＝前日は1台爆裂型（勝率はいつも通りで平均差枚だけ高い。翌日は機種のいつもより約−2pt）。🔥＝抽選が少ない日で、今週よく回されている上位15%の機種（✓登録なし。店全体より約+3.6pt）。🧊＝今週あまり回されていない下位15%の機種（直近30日より約−2.6pt）。🔄＝今週（月曜から前日まで）いつもより回されている機種（データからの推測{outlook.linear ? "。学習モデルの材料に含む" : "、+3.5%"}）。</div>
                  {outlook.linear ? <div style={{ fontSize: 11, color: "#8b93a3", margin: "0 0 6px", lineHeight: 1.6 }}>🧮見通し＝学習モデル（前日までの{outlook.linear.days}日・{outlook.linear.rows}件から毎回学び直し）。材料：機種のいつもの勝率（新機種の導入初日は除く）・直近30/7/3日・前日・その日の全イベントの過去勝率・イベント×機種の種類（ジャグラー/沖ドキ/AT）の過去勝率・そのイベントでの全台系率・直近30日と比べた稼働・月火の回され方・店全体の直近3日・月初/月末/店休日明け/曜日・3*3の対象など（v0.4.21）。12/17エクスポートの検証（6/18〜12/14、前日までで予想）：5台以上の機種の毎日1位の勝率は、日ごとの平均で52.2%（v0.4.20のモデル50.2%、10/27以降は49.3%と46.1%）、全台まとめると53.9%（同54.1%）。3〜4台の機種は勝率が大きく振れます。「旧」は前のやり方の数字、下の内訳は参考。{outlook.strongTarget ? "💪＝強い日に初当たりが良くなるAT機（北斗・吉宗）。" : ""}</div>
                    : <div style={{ fontSize: 11, color: "#5a6272", margin: "0 0 6px" }}>（データが{LIN_MIN_DATES}日分たまるまでは旧方式の見通しです）</div>}
                  <div style={{ fontSize: 11, color: "#8b93a3", margin: "4px 0 6px" }}>{outlook.linear ? "旧" : ""}見通し＝その機種のいつもの勝率に、今日の条件（{outlook.conds.map((c) => `${c.label}${c.days}日`).join("・")}{" "}／🎯対象）で過去どうだったかを日数に応じて足したもの。勝率＝差枚プラスの台の割合。</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {(outlookAll ? outlook.models : outlook.models.slice(0, 12)).map((m) => {
                      const d = m.est - m.base;
                      return (
                        <div key={m.key} style={{ background: "#12161d", border: `1px solid ${d >= 0.08 ? "#4a5a2a" : d <= -0.08 ? "#5a2a33" : "#232b37"}`, borderRadius: 6, padding: "7px 9px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 12 }}>
                            <span>{m.isRec && <span>⭐</span>}{m.strongHit && <span title={m.strongHit.label}>💪</span>}{m.isTarget && <span style={{ color: "#e8b34c" }}>🎯</span>}{m.week && m.week.level === "hot" && <span>🔄</span>}{m.shuyaku > 0 && <span style={{ color: "#f2d24b" }}>👑{m.shuyaku}</span>}{m.burst && <span title="前日は1台爆裂型（勝率はいつも通りで平均差枚だけ高い）。翌日は機種のいつもより約−2pt">⚡</span>}{hiddenTop.has(m.key) && <span title="抽選が少ない日で、今週よく回されている上位15%（✓登録なし）。店全体より約+3.6pt">🔥</span>}{weekCold.has(m.key) && <span title="今週あまり回されていない下位15%。直近30日より約−2.6pt">🧊</span>} {m.name}<span style={{ color: "#5a6272" }}>（{m.total}台）</span></span>
                            <span className="mono">見通し <b style={{ color: d >= 0.05 ? "#9ece6a" : d <= -0.05 ? "#e5697a" : "#c7cbd4" }}>{Math.round(m.est * 100)}%</b><span style={{ color: "#5a6272" }}>　いつも{Math.round(m.base * 100)}%{m.lin && <span>　旧{Math.round(m.estOld * 100)}%</span>}</span></span>
                          </div>
                          <div style={{ fontSize: 11, color: "#8b93a3", marginTop: 3, lineHeight: 1.7 }}>
                            {m.parts.map((p) => <span key={p.label} style={{ marginRight: 8, display: "inline-block", color: p.diff >= 0.05 ? "#9ece6a" : p.diff <= -0.05 ? "#e5697a" : "#8b93a3" }}>{p.label} {Math.round(p.rate * 100)}%（{p.days}日）</span>)}
                            {m.isRec && <span style={{ marginRight: 8, display: "inline-block", color: "#f2d24b" }}>⭐店のオススメ（今週・登録）</span>}
                            {m.strongHit && <span style={{ marginRight: 8, display: "inline-block", color: "#9ece6a" }}>💪{m.strongHit.label}</span>}
                            {m.week && m.week.level && <span style={{ marginRight: 8, display: "inline-block", color: m.week.level === "hot" ? "#9ece6a" : "#e5697a" }}>{m.week.level === "hot" ? "🔄今週よく回されている（オススメっぽい）" : "今週あまり回されていない"} {m.week.pct >= 0 ? "+" : ""}{Math.round(m.week.pct * 100)}%（月曜から{m.week.days}日分）</span>}
                            {m.targetPart && <span style={{ marginRight: 8, display: "inline-block", color: "#e8b34c" }}>🎯対象の日 {Math.round(m.targetPart.rate * 100)}%（{m.targetPart.days}日）</span>}
                            {m.balance && m.balance.pos !== "mid" && <span style={{ display: "inline-block", color: m.balance.pos === "lo" ? "#9ece6a" : "#e5697a" }}>⚖️直近30日が{m.balance.pos === "lo" ? "悪い→戻りやすい" : "良い→締めやすい"}（この機種で相関{m.balance.r.toFixed(2)}）</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {outlook.models.length > 12 && <button onClick={() => setOutlookAll((v) => !v)} style={{ ...chipBtn(false), marginTop: 8 }}>{outlookAll ? "上位12機種だけ表示" : `全${outlook.models.length}機種を表示`}</button>}
                  <div style={{ fontSize: 11, color: "#5a6272", marginTop: 8, lineHeight: 1.6 }}>
                    10/16の分析で分かっていること：台番号・台の位置・据え置きには法則が見つからない（576通り調べて偶然と同じ）／前日に同じ機種で上位だった台はわずかに下がり、大負けした台はわずかに上がる（1〜3%）。これらは各機種ページのピックアップの学習パターンに入っています。
                  </div>
                </>
              )}
            </div>
          )}
          <div style={S.card}>
            <div style={S.h}>📱 昼の見極め（AT機の初当たり）</div>
            <div style={S.note}>打っている途中のG数と初当たり回数を入れると、設定4以上の見込みが出ます。日次データで分かる限界があるので「見切りの根拠」に使ってください（上出来でも50%前後止まり。続行は台の示唆で判断）。回数はアナスロでRBに入る方（カバネリ＝ボーナス初当たり、喰種＝CZ、モンキー＝AT初当たり）。</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {SETTING_Z_PARAMS.map((x, i) => <button key={x.name} onClick={() => setNoonModel(i)} style={chipBtn(noonModel === i)}>{x.name}</button>)}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
              <input type="number" inputMode="numeric" value={noonG} onChange={(e) => setNoonG(e.target.value)} placeholder="G数" style={{ ...S.input, width: 100 }} />
              <button onClick={() => setNoonTotal((v) => !v)} style={chipBtn(noonTotal)}>{noonTotal ? "総回転数" : "通常時G数"}</button>
              <input type="number" inputMode="numeric" value={noonN} onChange={(e) => setNoonN(e.target.value)} placeholder="初当たり回数" style={{ ...S.input, width: 120 }} />
              <button onClick={() => setNoonStrong((v) => !v)} style={chipBtn(noonStrong)}>{noonStrong ? "強い日（8・2のつく日）" : "普通の日"}</button>
            </div>
            {(() => {
              const prm = SETTING_Z_PARAMS[noonModel]; const g = parseFloat(noonG), n = parseFloat(noonN);
              if (!(g > 0) || !(n >= 0)) return <div style={{ fontSize: 12, color: "#5a6272" }}>G数と回数を入れてください。</div>;
              const ng = noonTotal ? g * prm.ratio : g;
              const r = settingZ(prm, ng, n, noonStrong ? 0.2 : 0.1);
              const verdict = n <= r.m0 ? { t: "見切り候補（普段以下）", c: "#7aa2f7" } : r.p4 >= 0.5 ? { t: "かなり良い（台の示唆も確認）", c: "#e5484d" } : r.p4 >= 0.3 ? { t: "良い方", c: "#e8b34c" } : { t: "普通（様子見）", c: "#c7cbd4" };
              return (
                <div style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "8px 10px", fontSize: 12, lineHeight: 1.7 }}>
                  <div>通常時 {Math.round(ng).toLocaleString()}G で {n}回（1/{n > 0 ? Math.round(ng / n) : "―"}）・普段なら {r.m0.toFixed(1)}回（1/{Math.round(prm.base)}）</div>
                  <div>z <b>{r.z >= 0 ? "+" : ""}{r.z.toFixed(1)}</b>　設定4以上の見込み <b style={{ color: verdict.c }}>{Math.round(r.p4 * 100)}%</b>　設定6相当 {Math.round(r.p6 * 100)}%</div>
                  <div style={{ color: verdict.c, fontWeight: 700 }}>{verdict.t}</div>
                  {noonTotal && <div style={{ fontSize: 11, color: "#5a6272" }}>総回転→通常時は×{prm.ratio}（1日平均の比。AT中が長いと実際の通常時はもっと少ない）</div>}
                </div>
              );
            })()}
          </div>
          {dailyTotals.length > 0 && (
            <div style={S.card}>
              <div style={S.h}>📈 店全体の推移（民レポ）</div>
              <div style={S.note}>機種別の平均差枚×台数を全機種分（バラエティ含む）足し合わせています。</div>
              <div className="scrollbar" style={{ maxHeight: 420, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                {dailyTotals.map((d) => (
                  <div key={d.date} style={{ background: "#12161d", border: "1px solid #232b37", borderRadius: 6, padding: "7px 9px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap", fontSize: 12 }}>
                      <span className="mono">{d.date}<span style={{ color: "#5a6272" }}>（{WD[weekdayOf(d.date)]}）</span>{eventsOn(d.date).length > 0 && <span style={{ marginLeft: 4, fontSize: 11, color: isStrong(d.date) ? "#e5484d" : isSemi(d.date) ? "#9ece6a" : "#f2d24b" }}>{eventsOn(d.date).join("、")}</span>}</span>
                      <span className="mono">総差枚 <b style={{ color: (d.total ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(d.total)}</b></span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: "#8b93a3", marginTop: 2 }}>1台平均 <span style={{ color: (d.avg ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(d.avg)}</span>　平均G {fmt(d.avgG)}　{d.n}台</div>
                    {d.marks.length > 0 && <div style={{ fontSize: 11, marginTop: 3, lineHeight: 1.6 }}>{d.marks.map((m, i) => <span key={i} style={{ color: markColor(m.mark), marginRight: 8, display: "inline-block" }}>{m.mark}{m.name}</span>)}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {ovrDates.length > 0 && (
            <div style={S.card}>
              <div style={S.h}>📅 イベントを選んで過去を見る</div>
              <div style={S.note}>イベントを選ぶと、そのイベントがあった過去の日の結果（民レポ）をまとめて表示します。「イベント無し」を選ぶと通常日の結果が見られます。黄色の🎯はその日の対象機種です。</div>
              <select value={evHist} onChange={(e) => setEvHist(e.target.value)} style={{ ...S.input, width: "100%", marginBottom: 10 }}>
                <option value="">イベントを選択...</option>
                <option value={NO_EVENT_LABEL}>{NO_EVENT_LABEL}（通常日）</option>
                {allEventNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {evHistory && (evHistory.dates.length === 0 ? <div style={{ fontSize: 12, color: "#5a6272" }}>このイベントの日の民レポはまだありません。</div> : (
                <>
                  <div style={{ fontSize: 12, color: "#c7cbd4", marginBottom: 8 }}>
                    {evHistory.dates.length}回　平均の総差枚 <span className="mono" style={{ color: (evHistory.avgTotal ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(evHistory.avgTotal)}</span>　1台平均 <span className="mono" style={{ color: (evHistory.avgPer ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(evHistory.avgPer)}</span>
                  </div>
                  <div className="scrollbar" style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                    {evHistory.totals.map((t) => {
                      const tgMap = targetsOn(t.date);
                      const tgKeys = new Set([...tgMap.values()].flatMap((x) => [...x]));
                      const tgRows = ovr[t.date].modelRows.filter((r) => tgKeys.has(resolve(r.name)));
                      return (
                        <div key={t.date} style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 6, padding: "7px 9px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6, fontSize: 12 }}>
                            <span className="mono">{t.date}（{WD[weekdayOf(t.date)]}）{eventsOn(t.date).length > 0 && <span style={{ color: "#5a6272", fontSize: 10 }}> {eventsOn(t.date).join("、")}</span>}</span>
                            <span className="mono">総差枚 <b style={{ color: (t.total ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(t.total)}</b>　平均{fmtSigned(t.avg)}　G{fmt(t.avgG)}</span>
                          </div>
                          {tgRows.length > 0 && (
                            <div style={{ fontSize: 11, marginTop: 4, color: "#e8b34c" }}>
                              🎯 {tgRows.map((r) => { const mk = classifyMinRepoMark(r); return <span key={r.name} style={{ marginRight: 8 }}>{r.name} <span className="mono" style={{ color: r.hiddenNegative || (r.avgSada ?? 0) < 0 ? "#e5697a" : "#9ece6a" }}>{r.hiddenNegative ? "マイナス" : fmtSigned(r.avgSada)}</span>{mk && <span style={{ color: markColor(mk) }}> {mk}</span>}</span>; })}
                            </div>
                          )}
                          {t.marks.length > 0 && (
                            <div style={{ fontSize: 11, marginTop: 4 }}>{t.marks.map((m, i) => <span key={i} style={{ color: markColor(m.mark), marginRight: 8 }}>{m.mark}{m.name}</span>)}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <Collapse title={`この日の機種別成績（マークが付いた割合の高い順・${evHistory.models.length}機種）`}>
                    <div className="scrollbar" style={{ maxHeight: 360, overflow: "auto" }}>
                      <table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%" }}>
                        <thead><tr><th style={S.th}>機種</th><th style={{ ...S.th, textAlign: "right" }}>回数</th><th style={{ ...S.th, textAlign: "right" }}>マーク率</th><th style={{ ...S.th, textAlign: "right" }}>平均差枚</th><th style={{ ...S.th, textAlign: "right" }}>🎯対象</th></tr></thead>
                        <tbody>{evHistory.models.map((m) => (
                          <tr key={m.key}>
                            <td style={{ ...S.td, whiteSpace: "normal" }}>{displayNameOf[m.key] || m.key}</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right" }}>{m.n}</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right" }}>{Math.round(m.markRate * 100)}%</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right", color: (m.avg ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(m.avg)}</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right", color: "#e8b34c" }}>{m.target ? `${m.target}回（マーク${m.targetMarks}）` : "―"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </Collapse>
                  <Collapse title="この日の末尾別成績">
                    <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
                      <thead><tr><th style={S.th}>末尾</th><th style={{ ...S.th, textAlign: "right" }}>平均差枚</th><th style={{ ...S.th, textAlign: "right" }}>勝率</th></tr></thead>
                      <tbody>{evHistory.digits.map((x) => (
                        <tr key={x.name}>
                          <td style={S.td}>{x.name}</td>
                          <td className="mono" style={{ ...S.td, textAlign: "right", color: x.n && x.sum / x.n >= 0 ? "#9ece6a" : "#e5697a" }}>{x.n ? fmtSigned(x.sum / x.n) : "―"}{x.hidden > 0 && <span style={{ color: "#5a6272", fontSize: 10 }}>（マイナス非表示{x.hidden}回）</span>}</td>
                          <td className="mono" style={{ ...S.td, textAlign: "right" }}>{x.total ? `${Math.round((x.wins / x.total) * 100)}%` : "―"}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </Collapse>
                </>
              ))}
            </div>
          )}
          {ovrGridDates.length > 0 && (
            <Collapse title={`📋 機種×日付マトリクス（☆◎◯▲、${ovrGridEventFilter.length ? `選んだイベントの日・${ovrGridDates.length}日` : "直近30日"}）`} defaultOpen>
              <div style={S.note}>台数の多い順。イベントを選ぶと、そのイベントがあった日付だけを並べます（複数選択可。何も選ばない時は直近30日）。青い枠はその日バラエティ（1台設置）だったセル、黄色い背景はイベント対象機種🎯です。日付の色：赤＝強いイベント・緑＝準イベント・黄＝イベント。</div>
              {renderEventMultiSelect(ovrGridEventFilter, setOvrGridEventFilter)}
              {!ovrGridDates.length && <div style={{ fontSize: 12, color: "#5a6272", marginBottom: 6 }}>選んだイベントの日の民レポはまだありません。</div>}
              <div className="scrollbar" style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", fontSize: 11 }}>
                  <thead><tr><th style={{ ...S.th, position: "sticky", left: 0, background: "#1b212b" }} />{ovrGridDates.map((d) => <th key={d} className="mono" title={eventsOn(d).join("、")} style={{ ...S.th, fontSize: 9, color: isStrong(d) ? "#e5484d" : isSemi(d) ? "#9ece6a" : eventsOn(d).length ? "#f2d24b" : "#5a6272" }}>{d.slice(5)}</th>)}</tr></thead>
                  <tbody>{ovrGridRows.map((k) => (
                    <tr key={k}>
                      <td title={displayNameOf[k] || k} style={{ ...S.td, position: "sticky", left: 0, background: "#1b212b", maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis", color: "#c7cbd4" }}>{displayNameOf[k] || k}</td>
                      {ovrGridDates.map((d) => { const c = ovrMark[k] && ovrMark[k][d]; return <td key={d} className="mono" style={{ ...S.td, textAlign: "center", color: c && c.mark ? markColor(c.mark) : "#2a323f", boxShadow: c && c.variety ? "inset 0 0 0 1px rgba(122,162,247,0.5)" : undefined, background: isTargetOn(d, k) ? "rgba(232,179,76,0.13)" : undefined }}>{c && c.mark ? c.mark : "・"}</td>; })}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </Collapse>
          )}
          {ovrDates.length > 0 && (
            <Collapse title="🎰 機種を選んで過去一覧を見る">
              <select value={modelHist} onChange={(e) => setModelHist(e.target.value)} style={{ ...S.input, width: "100%", marginBottom: 10 }}>
                <option value="">機種を選択...</option>
                {ovrGridRows.map((k) => <option key={k} value={k}>{displayNameOf[k] || k}</option>)}
              </select>
              {modelHist && (
                <table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%" }}>
                  <thead><tr><th style={S.th}>日付</th><th style={{ ...S.th, textAlign: "right" }}>平均差枚</th><th style={{ ...S.th, textAlign: "right" }}>G数</th><th style={{ ...S.th, textAlign: "right" }}>出率</th><th style={{ ...S.th, textAlign: "right" }}>勝率</th></tr></thead>
                  <tbody>{[...ovrDates].reverse().map((d) => {
                    const r = ovr[d].modelRows.find((x) => resolve(x.name) === modelHist);
                    if (!r) return null;
                    const mk = classifyMinRepoMark(r);
                    return (
                      <tr key={d}>
                        <td className="mono" style={S.td}>{mk && <span style={{ color: markColor(mk), marginRight: 4 }}>{mk}</span>}{d}{r.isVariety && <span style={{ color: "#7aa2f7", fontSize: 10 }}> 1台({r.no})</span>}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right", color: (r.avgSada ?? -1) >= 0 ? "#9ece6a" : "#e5697a" }}>{r.hiddenNegative ? "マイナス" : fmtSigned(r.avgSada)}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{fmt(r.avgGsu)}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{r.shutsu === null ? "―" : `${r.shutsu}%`}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{r.total && !r.isVariety ? `${r.wins}/${r.total}` : "―"}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              )}
            </Collapse>
          )}
          {ovrDates.length > 0 && (
            <Collapse title="🔢 末尾別（直近の日）">
              {(() => {
                const d = ovrDates[ovrDates.length - 1];
                return (
                  <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
                    <thead><tr><th style={S.th}>{d}</th><th style={{ ...S.th, textAlign: "right" }}>平均差枚</th><th style={{ ...S.th, textAlign: "right" }}>平均G数</th><th style={{ ...S.th, textAlign: "right" }}>勝率</th><th style={{ ...S.th, textAlign: "right" }}>出率</th></tr></thead>
                    <tbody>{ovr[d].digitRows.map((r) => (
                      <tr key={r.name}>
                        <td style={S.td}>{r.name}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right", color: r.hiddenNegative || (r.avgSada ?? 0) < 0 ? "#e5697a" : "#9ece6a" }}>{r.hiddenNegative ? "マイナス" : fmtSigned(r.avgSada)}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{fmt(r.avgGsu)}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{r.total ? `${r.wins}/${r.total}` : "―"}</td>
                        <td className="mono" style={{ ...S.td, textAlign: "right" }}>{r.shutsu === null ? "―" : `${r.shutsu}%`}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                );
              })()}
            </Collapse>
          )}
        </div>
      )}

      {/* =================================================================== 機種ページ（v0.3.0：プラザ2と同じ構成） */}
      {viewMode === "page" && currentPage && (
        <div>
          {/* ページ名・正式名称（編集はロック解除時だけ） */}
          {unlocked ? (
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                <Pencil size={14} color="#5a6272" />
                <input defaultValue={currentPage.name} key={`n-${currentPage.id}`} onBlur={(e) => e.target.value !== currentPage.name && updatePage(currentPage.id, { name: e.target.value })} placeholder="ページ名（例：マイジャグ）"
                  style={{ fontSize: 16, fontWeight: 700, background: "transparent", border: "none", borderBottom: "1px dashed #2a323f", color: "#e7e9ee", padding: "4px 2px", flex: "1 1 200px", minWidth: 0 }} />
                <button style={S.ghost} disabled={pages[0] && pages[0].id === currentPage.id} onClick={() => movePage(currentPage.id, -1)} title="タブを左へ">◀ 左へ</button>
                <button style={S.ghost} disabled={pages.length && pages[pages.length - 1].id === currentPage.id} onClick={() => movePage(currentPage.id, 1)} title="タブを右へ">右へ ▶</button>
                <button style={{ ...S.ghost, color: "#e5697a" }} onClick={() => window.confirm("このページを削除しますか？（データ自体は消えません）") && deletePage(currentPage.id)}><Trash2 size={11} /> ページ削除</button>
              </div>
              <div style={{ fontSize: 11, color: "#5a6272", marginBottom: 6 }}>正式名称（アナスロ・民レポと連携。複数機種を束ねる場合は1つずつ追加）</div>
              <ModelChips icon="" options={modelOptions} resolve={resolve} names={splitNames(currentPage.officialName)}
                onAdd={(n) => updatePage(currentPage.id, { officialName: joinNames([...splitNames(currentPage.officialName).filter((x) => !modelNamesMatch(x, n, resolve)), n.trim()]) })}
                onRemove={(n) => updatePage(currentPage.id, { officialName: joinNames(splitNames(currentPage.officialName).filter((x) => x !== n)) })} />
            </div>
          ) : (
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>{currentPage.name || "（無題）"}</div>
          )}

          {!pageNameKeys.size ? (
            <div style={S.card}><div style={S.note}>このページにはまだ機種が登録されていません。{unlocked ? "上の欄から正式名称を追加してください。" : "「🔧 共通設定」で暗証番号を解除すると設定できます。"}</div></div>
          ) : !engine ? (
            <div style={S.card}><div style={S.note}>この機種のアナスロデータがまだありません。</div></div>
          ) : (
            <div className="tracker-grid">
              {/* ---------------- 左列 ---------------- */}
              <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
                {unlocked ? (
                  <div style={{ ...S.card, marginBottom: 0 }}>
                    <div style={S.h}>このページのデータ</div>
                    <div style={S.note}>データの入力は「🔧 共通設定」タブのアナスロから行います。正式名称が一致すると、ここには自動で反映されます。</div>
                    <Status s={pageStatus} />
                    <div style={{ marginTop: 12, borderTop: "1px solid #2a323f", paddingTop: 12 }}>
                      <button onClick={() => setDateListOpen((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", fontSize: 12, fontWeight: 700, color: "#c7cbd4", background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left", marginBottom: dateListOpen ? 8 : 0 }}>
                        {dateListOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}登録済みの日付（{pageDates.length}件）
                      </button>
                      {dateListOpen && (
                        <div className="scrollbar" style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                          {[...pageDates].reverse().map((d) => (
                            <div key={d} style={S.row}>
                              <span>
                                <span className="mono">{d}</span>
                                {eventsOn(d).length > 0 && <span style={{ marginLeft: 6, color: isStrong(d) ? "#e5484d" : isSemi(d) ? "#9ece6a" : "#f2d24b" }}>{isStrong(d) ? "★" : isSemi(d) ? "🚩" : "☆"}{eventsOn(d).join("、")}</span>}
                                <span style={{ marginLeft: 6, color: "#5a6272" }}>{allMachines.filter((m) => recOf(m.key, d)).length}台</span>
                              </span>
                              {confirmDeleteDate === d ? (
                                <span style={{ display: "flex", gap: 8 }}>
                                  <button onClick={() => deletePageDate(d)} style={{ fontSize: 11, color: "#e5697a", background: "none", border: "none", cursor: "pointer" }}>削除する</button>
                                  <button onClick={() => setConfirmDeleteDate(null)} style={{ fontSize: 11, color: "#8b93a3", background: "none", border: "none", cursor: "pointer" }}>取消</button>
                                </span>
                              ) : (
                                <button onClick={() => setConfirmDeleteDate(d)} title="この日のこのページのデータを削除" style={{ background: "none", border: "none", cursor: "pointer", color: "#5a6272" }}><Trash2 size={13} /></button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      <div style={{ marginTop: 10 }}>
                        {confirmReset ? (
                          <div style={{ display: "flex", gap: 8, fontSize: 12, flexWrap: "wrap" }}>
                            <span style={{ color: "#e5697a" }}>このページのデータを全て削除しますか？（元に戻せません）</span>
                            <button onClick={resetPageData} style={{ color: "#e5697a", background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>はい</button>
                            <button onClick={() => setConfirmReset(false)} style={{ color: "#8b93a3", background: "none", border: "none", cursor: "pointer" }}>いいえ</button>
                          </div>
                        ) : (
                          <button onClick={() => setConfirmReset(true)} style={{ fontSize: 11, color: "#5a6272", background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}><RotateCcw size={11} />このページのデータをリセット</button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ ...S.card, marginBottom: 0, fontSize: 12, color: "#8b93a3", display: "flex", alignItems: "center", gap: 8 }}><Lock size={13} />データ入力はロック中です。「🔧 共通設定」タブで暗証番号を入力すると解除できます。</div>
                )}

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>📋 台番号×日付マトリクス表</div>
                  <div style={S.note}>台番号ごとに、日付ごとの記号を一覧表示します。イベントを選ぶと、そのイベントがあった日付だけに絞り込めます（複数選択可）。何も選ばない時は直近30日分を表示します。</div>
                  {renderEventMultiSelect()}
                  <div style={{ ...S.note, marginBottom: 8 }}><span style={{ color: SYMBOL_COLORS["☆"] }}>☆</span>＝読み取り上位20%＋プラス　<span style={{ color: SYMBOL_COLORS["〇"] }}>〇</span>＝上位50%＋プラス　<span style={{ color: SYMBOL_COLORS["▽"] }}>▽</span>＝上位50%だがマイナス　<span style={{ color: SYMBOL_COLORS["□"] }}>□</span>＝中間　<span style={{ color: "#8b93a3" }}>×</span>＝推定低設定（下位20%）　－＝判定不可（回転数不足）。点線の下線は個別台の代用データ。黄色い背景＝その日のイベント対象機種🎯。日付の色：赤＝強いイベント・緑＝準イベント・黄＝イベント。日付の下の「☆〇4/12」＝その日☆〇だった台数／判定できた台数（出る日・出ない日の目安。赤＝半分以上、黄＝3割以上）。右上の💎＝本物の高設定っぽい出方、⚡＝誤爆っぽい出方（ジャグラーはRB確率、VVV・VVV2はBB1回あたりのG数、ミリオンゴッドはBBの少なさで判定。目安です）。</div>
                  {renderSymbolGrid(gridDates, pageMachines)}
                </div>

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>🎰 設定期待度マトリクス表</div>
                  <div style={S.note}>
                    大きい数字＝設定期待度（0〜100、回転数が少ないほど0側に寄せた値）、右下の小さい数字＝寄せる前の生の読み取り。<span style={{ color: "#e8b34c" }}>▼</span>＝回転数が少ないのに出ている台（設定ではなく展開の可能性）。色：赤75以上／黄60／緑45／青30／灰。日付・イベントの絞り込みは上の表と共通です。
                    {[...engine.ctx.modelCtx.values()].map((c) => (
                      <div key={c.key}>・{displayNameOf[c.key] || c.key}：{c.profile ? "確率表あり（設定判別）" : "確率表なし（店内の合算確率の順位で暫定判定）"}・G数は{c.gtype === "normal" ? "通常時（上限3900）" : c.gtype === "total" ? "総回転数（上限8000）" : "未判定（上限3900で計算）"}</div>
                    ))}
                  </div>
                  {renderExpGrid(gridDates, pageMachines)}
                </div>
              </div>

              {/* ---------------- 右列 ---------------- */}
              <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end", marginBottom: 10 }}>
                    {RANGE_OPTIONS.map((r) => <button key={r.key} onClick={() => { setRange(r.key); setUseCustomRange(false); }} style={chipBtn(!useCustomRange && range === r.key)}>{r.label}</button>)}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", justifyContent: "flex-end", marginBottom: 12 }}>
                    <span style={{ fontSize: 11, color: "#5a6272" }}>期間を指定：</span>
                    <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} style={{ ...S.input, fontSize: 11, padding: "5px 6px", borderColor: useCustomRange ? "#4fd1c5" : "#2a323f" }} />
                    <span style={{ fontSize: 11, color: "#5a6272" }}>〜</span>
                    <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} style={{ ...S.input, fontSize: 11, padding: "5px 6px", borderColor: useCustomRange ? "#4fd1c5" : "#2a323f" }} />
                    <button onClick={() => setUseCustomRange(true)} disabled={!customStart || !customEnd} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "1px solid #4fd1c5", background: useCustomRange ? "rgba(79,209,197,0.12)" : "transparent", color: "#4fd1c5", cursor: customStart && customEnd ? "pointer" : "not-allowed", opacity: customStart && customEnd ? 1 : 0.5 }}>適用</button>
                    {useCustomRange && <button onClick={() => setUseCustomRange(false)} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "1px solid #2a323f", background: "transparent", color: "#8b93a3", cursor: "pointer" }}>解除</button>}
                  </div>
                  {!selected.length ? (
                    <div style={{ height: 280, display: "flex", alignItems: "center", justifyContent: "center", color: "#5a6272", fontSize: 13, textAlign: "center" }}>下の「表示する台番」から台を選ぶと、ここにグラフが表示されます。</div>
                  ) : (
                    <ResponsiveContainer width="100%" height={320}>
                      <LineChart data={chartData} margin={{ top: 14, right: 8, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#232b37" />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#8b93a3" }} tickFormatter={(d) => md(d)} minTickGap={12} />
                        <YAxis tick={{ fontSize: 10, fill: "#8b93a3" }} width={48} />
                        <Tooltip contentStyle={{ background: "#1b212b", border: "1px solid #2a323f", borderRadius: 8, fontSize: 12 }} labelFormatter={(label, payload) => { const ev = payload && payload[0] && payload[0].payload ? payload[0].payload.event : ""; return ev ? `${label}（${ev}）` : label; }} />
                        {selected.length <= 12 && <Legend wrapperStyle={{ fontSize: 10 }} />}
                        <ReferenceLine y={0} stroke="#3a4353" />
                        {chartMarks.closed.map((d) => { const band = getBandRange(chartData.map((x) => x.date), d); return band ? <ReferenceArea key={`closed-${d}`} x1={band.x1} x2={band.x2} fill="#5a6272" fillOpacity={0.28} stroke="none" label={{ value: "休", position: "insideTop", fill: "#c7cbd4", fontSize: 10 }} /> : null; })}
                        {chartMarks.nodata.map((d) => { const band = getBandRange(chartData.map((x) => x.date), d); return band ? <ReferenceArea key={`nodata-${d}`} x1={band.x1} x2={band.x2} fill="#7a3038" fillOpacity={0.25} stroke="none" label={{ value: "なし", position: "insideTop", fill: "#e5697a", fontSize: 9 }} /> : null; })}
                        {chartMarks.d2.map((d) => <ReferenceLine key={`d2-${d}`} x={d} stroke={DIGIT2_COLOR} strokeDasharray="2 2" strokeOpacity={0.55} label={{ value: "2", position: "top", fill: DIGIT2_COLOR, fontSize: 9 }} />)}
                        {chartMarks.d7.map((d) => <ReferenceLine key={`d7-${d}`} x={d} stroke={DIGIT7_COLOR} strokeDasharray="2 2" strokeOpacity={0.55} label={{ value: "7", position: "top", fill: DIGIT7_COLOR, fontSize: 9 }} />)}
                        {chartMarks.strong.map((x) => <ReferenceLine key={`st-${x.date}`} x={x.date} stroke="#e5484d" strokeDasharray="5 3" strokeWidth={2} label={{ value: "★", position: "top", fill: "#e5484d", fontSize: 10 }} />)}
                        {chartMarks.semi.map((x) => <ReferenceLine key={`se-${x.date}`} x={x.date} stroke="#9ece6a" strokeDasharray="2 4" strokeOpacity={0.8} label={{ value: "🚩", position: "top", fill: "#9ece6a", fontSize: 9 }} />)}
                        {chartMarks.ev.map((x) => <ReferenceLine key={`ev-${x.date}`} x={x.date} stroke="#f2d24b" strokeDasharray="4 3" label={{ value: "☆", position: "top", fill: "#f2d24b", fontSize: 11 }} />)}
                        {selected.map((k, i) => { const m = machineByKey.get(k); return m ? <Line key={k} type="monotone" dataKey={k} name={machineLabel(m)} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} /> : null; })}
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                  <div style={{ fontSize: 11, color: "#5a6272", marginTop: 6, lineHeight: 1.6 }}>単位：枚（その日の差枚）　★(赤) = 強いイベント　☆(黄) = イベント　🚩(緑) = 準イベント　水色点線 = 2のつく日　オレンジ点線 = 7のつく日　グレー帯 = 店休日　赤い帯 = データなし</div>
                </div>

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                    <div style={{ ...S.h, marginBottom: 0, display: "flex", alignItems: "center", gap: 6 }}><ListChecks size={14} />表示する台番（{selected.length}/{pageMachines.length}）</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <label style={{ fontSize: 11, color: "#8b93a3", display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}><input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />過去の台番も表示</label>
                      <button onClick={() => setSelected(pageMachines.map((m) => m.key))} style={{ fontSize: 12, color: "#4fd1c5", background: "none", border: "1px solid #2a4a47", borderRadius: 6, padding: "4px 10px", cursor: "pointer" }}>全選択</button>
                      <button onClick={() => setSelected([])} style={{ fontSize: 12, color: "#8b93a3", background: "none", border: "1px solid #2a323f", borderRadius: 6, padding: "4px 10px", cursor: "pointer" }}>全解除</button>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {pageMachines.map((m) => {
                      const idx = selected.indexOf(m.key);
                      const color = idx >= 0 ? PALETTE[idx % PALETTE.length] : "#2a323f";
                      return <button key={m.key} className="mono" onClick={() => setSelected((sl) => (idx >= 0 ? sl.filter((x) => x !== m.key) : [...sl, m.key]))} style={{ fontSize: 12, padding: "6px 9px", borderRadius: 6, cursor: "pointer", border: `1px solid ${color}`, background: idx >= 0 ? `${color}22` : "transparent", color: idx >= 0 ? color : "#5a6272" }}>{isMultiModel ? `${m.model} ${m.no}` : m.no}</button>;
                    })}
                  </div>
                </div>

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>日別データを見る</div>
                  <input type="date" value={effViewDate} onChange={(e) => setViewDate(e.target.value)} style={{ ...S.input, marginBottom: 12, marginTop: 4 }} />
                  {!viewDateList.length ? (
                    <div style={{ fontSize: 12, color: "#5a6272" }}>この日のデータはまだありません。</div>
                  ) : (
                    <>
                      <div style={{ fontSize: 11, color: "#8b93a3", marginBottom: 6, lineHeight: 1.6 }}>カバネリ・喰種・モンキーは「初当たり（RB）が普段より何SD多いか（z）」と設定4以上の見込み（4↑）。zは+1.5で上位約7%、+2で上位2〜3%。それ以外の機種の設定っぽさ（0〜100）＝初当たり・その台のいつもより粘られたか・差枚を機種の中で比べた平均。🔥入ってそう／💤見切り（回されず差枚も中途半端）。マイジャグで確かめると、設定っぽさ下位1/5はRB 1/418・上位1/5は1/278。</div>
                      <div className="scrollbar" style={{ maxHeight: 300, overflow: "auto", marginBottom: 14 }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                          <thead><tr><th style={S.th}>台番</th><th style={{ ...S.th, textAlign: "right" }}>差枚</th><th style={{ ...S.th, textAlign: "right" }}>G数</th><th style={{ ...S.th, textAlign: "center" }}>記号</th><th style={{ ...S.th, textAlign: "right" }}>期待度</th><th style={{ ...S.th, textAlign: "right" }}>設定っぽさ</th></tr></thead>
                          <tbody>{viewDateList.map(({ m, r }) => (
                            <tr key={m.key} style={{ borderTop: "1px solid #232b37" }}>
                              <td className="mono" style={{ padding: "6px 6px", color: "#c7cbd4" }}>{isMultiModel ? machineLabel(m) : m.no}{r.src === "m" && <span style={{ color: "#bb9af7", fontSize: 10 }}> 代用</span>}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", fontWeight: 700, color: (r.s ?? 0) >= 0 ? "#9ece6a" : "#e5697a" }}>{r.s === null ? "―" : `${fmtSigned(r.s)}枚`}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", color: "#8b93a3" }}>{fmt(r.g)}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "center", fontWeight: 700, color: SYMBOL_COLORS[r.sym] }}>{r.sym}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", color: r.exp ? fiveBandColor(Math.round(r.exp.score * 100)) : "#5a6272" }}>{r.exp ? Math.round(r.exp.score * 100) : "―"}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", whiteSpace: "nowrap", color: r.sz ? (r.sz.z >= 1.5 ? "#e5484d" : r.sz.z >= 0.5 ? "#e8b34c" : r.sz.z <= -0.5 ? "#7aa2f7" : "#c7cbd4") : r.setLike !== null && r.setLike !== undefined ? fiveBandColor(r.setLike) : "#5a6272" }}>{r.sz ? <>{r.sz.z >= 0 ? "+" : ""}{r.sz.z.toFixed(1)}<span style={{ fontSize: 10, color: "#8b93a3" }}> 4↑{Math.round(r.sz.p4 * 100)}%</span></> : <>{r.iri && <span title="入ってそう">🔥</span>}{r.mikiri && <span title="見切り" style={{ color: "#8b93a3" }}>💤</span>}{r.setLike ?? "―"}</>}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                      <div style={{ borderTop: "1px solid #2a323f", paddingTop: 12 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                          <div style={{ ...S.h, marginBottom: 0 }}>この日までの差枚推移</div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{[7, 10, 20, 30].map((w) => <button key={w} onClick={() => setViewWindow(w)} style={chipBtn(viewWindow === w)}>{w}日間</button>)}</div>
                        </div>
                        <div className="mini-grid">
                          {viewWindowSeries.map((x) => <React.Fragment key={x.key}>{MiniChart({ title: isMultiModel ? machineLabel(x.m) : x.m.no, series: x.series, total: x.total, height: 100, axis: false })}</React.Fragment>)}
                        </div>
                      </div>
                      <div style={{ borderTop: "1px solid #2a323f", paddingTop: 12, marginTop: 14 }}>
                        <div style={S.h}>この日までの設定期待度マトリクス表</div>
                        {renderExpGrid([...viewWindowDates].reverse(), viewDateList.map((x) => x.m))}
                      </div>
                    </>
                  )}
                </div>

                {machineSummaries.length > 0 && (
                  <div style={{ ...S.card, marginBottom: 0 }}>
                    <div style={{ ...S.h, marginBottom: 12 }}>台別チャート（{useCustomRange ? "指定期間" : (RANGE_OPTIONS.find((r) => r.key === range) || {}).label}・累計差枚）</div>
                    <div className="mini-grid wide">
                      {machineSummaries.map((x) => <React.Fragment key={x.key}>{MiniChart({ title: isMultiModel ? machineLabel(x.m) : x.m.no, series: x.series, total: x.count ? x.total : null, height: 130, axis: true, marks: { closed: chartMarks.closed, d2: chartMarks.d2, d7: chartMarks.d7, strong: chartMarks.strong } })}</React.Fragment>)}
                    </div>
                  </div>
                )}

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>〇のつく日 平均差枚</div>
                  <div style={S.note}>数字を選ぶと、その数字で終わる日付（例：2 なら 2日・12日・22日）の平均差枚を台ごとに計算します（このページの全期間データが対象）。</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                      <button key={d} onClick={() => setLuckyDigit(d === luckyDigit ? null : d)} className="mono" style={{ width: 34, height: 34, borderRadius: 8, cursor: "pointer", border: `1px solid ${luckyDigit === d ? "#e8b34c" : "#2a323f"}`, background: luckyDigit === d ? "rgba(232,179,76,0.15)" : "transparent", color: luckyDigit === d ? "#e8b34c" : "#c7cbd4", fontSize: 13, fontWeight: 700 }}>{d}</button>
                    ))}
                  </div>
                  {luckyDigit === null ? <div style={{ fontSize: 12, color: "#5a6272" }}>上の数字を選んでください。</div>
                    : !luckyDay.stats.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>該当する日付のデータがまだありません。</div> : (
                    <>
                      <div style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 8, padding: "10px 12px", marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 12, color: "#8b93a3" }}>全体合計差枚の平均（{luckyDay.dayCount}日分）</span>
                        <span className="mono" style={{ fontSize: 16, fontWeight: 800, color: luckyDay.avgTotal >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(luckyDay.avgTotal)}枚</span>
                      </div>
                      <div className="scrollbar" style={{ maxHeight: 260, overflowY: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                          <thead><tr><th style={S.th}>台番</th><th style={{ ...S.th, textAlign: "right" }}>平均差枚</th><th style={{ ...S.th, textAlign: "right" }}>該当日数</th></tr></thead>
                          <tbody>{luckyDay.stats.map((x) => (
                            <tr key={x.key} style={{ borderTop: "1px solid #232b37" }}>
                              <td className="mono" style={{ padding: "6px 6px", color: "#c7cbd4" }}>{isMultiModel ? machineLabel(x.m) : x.m.no}</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", fontWeight: 700, color: x.avg >= 0 ? "#9ece6a" : "#e5697a" }}>{fmtSigned(x.avg)}枚</td>
                              <td className="mono" style={{ padding: "6px 6px", textAlign: "right", color: "#5a6272" }}>{x.count}日</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>

                  <div style={{ ...S.card, marginBottom: 0 }}>
                    <div style={{ ...S.h, fontSize: 14 }}>{pickTitle}</div>
                    <div style={S.note}>
                      {engine.pick.lastDate}までのデータで予想。過去の「パターンに当てはまった台の、予想日（データの次の営業日）の☆〇率 − 全体の☆〇率（基準{engine.learned.base !== null ? `${(engine.learned.base * 100).toFixed(1)}%` : "―"}）」を点数にして合計しています。学習済みパターン{engine.learned.weights.size}件（データ{engine.ctx.dates.length}日・サンプル数15未満のパターンは使いません）。
                      「前日」＝データの最後の日、「予想日」＝予想する日。[日]＝その日・機種の材料（同じ日の台は全部同じ）、[台]＝その台の材料。ランクは「予想勝率」＝今日の機種の見通し（全体データの🔮と同じ）＋台の点数×0.01%で付けます（台の点数はランクの境目でわずかに効く程度。12/14の解析で、点数で同じ機種の中の台を当てる力は無かったため）：S≥56.5% / A≥48% / B≥43% / C≥39% / D≥33% / E（v0.4.17。10/27以降のバックテストで S60%・A55%・B42%・C40%・D36%・E31%）。機種の見通しが出ない時は台の点数だけ（S≥100 / A≥60 / B≥-10 / C≥-60 / D≥-100）。並び順は機種の見通しの順、同じ機種の中では<b>前3日の差枚が少ない（凹んでいる）順</b>です（v0.4.19。12/15の解析：同じ機種の中で前3日の凹み下位1/4は勝率41.2%・平均+33枚、好調の上位1/4は39.0%・−34枚。店は出た台を下げ、凹んだ台に戻す寄り）。📉凹み＝機種内で前3日の下位1/4、📈好調＝上位1/4。🏅＝通算成績が機種内1位（100日以上・勝率が機種平均より+5pt以上）。玉屋本店では、出た台の並び（塊）や台番の固定の傾向は見つかっていません（隣の出玉に釣られず、★本命と台の動きで選ぶ）。
                    </div>
                    {(() => { const hit = Object.keys(PICKUP_RELIABILITY).filter((n) => pageNameKeys.has(resolve(n))).map((n) => PICKUP_RELIABILITY[n]); return hit.length ? <div style={{ fontSize: 12, color: "#e8b34c", background: "rgba(232,179,76,0.08)", border: "1px solid #5a4a2a", borderRadius: 6, padding: "7px 9px", marginBottom: 10, lineHeight: 1.6 }}>⚠️ 参考表示：{hit.join(" ")}</div> : null; })()}
                    {engine.learned.weights.size === 0 && <div style={{ fontSize: 12, color: "#e8b34c", marginBottom: 10 }}>データ蓄積中です。サンプル数がそろったパターンから順に点数が付きます（それまでは全台0pt）。</div>}
                    {(() => { const st = engine.pick.list.filter((p) => p.seat && (p.seat.tier === "star" || p.seat.tier === "super")); if (!st.length) return null; const byM = new Map(); st.forEach((p) => { const k = isMultiModel ? (engine.ctx.machines.get(p.key) || {}).model || "" : ""; if (!byM.has(k)) byM.set(k, []); byM.get(k).push(p.seat.tier === "super" ? `${p.no}★★` : p.no); }); return <div style={{ fontSize: 12, color: "#4fd1c5", background: "rgba(79,209,197,0.08)", border: "1px solid #2a4a48", borderRadius: 6, padding: "6px 9px", marginBottom: 8, lineHeight: 1.6 }}>🎯 ★本命（同じ機種の中で先に座る台）：{[...byM.entries()].map(([k, nos]) => <span key={k} style={{ marginRight: 8, display: "inline-block" }}>{k ? `${k} ` : ""}<b className="mono">{nos.slice(0, 10).join("・")}</b>番</span>)}<div style={{ fontSize: 11, color: "#8b93a3" }}>ランクとは別の目安（★★＝超本命）。同じ機種のほかの台より、★★超本命は+3pt・+190枚（AT機）、SAO2の★は+5pt、ジャグラーの★は+3pt高めでした（12/21エクスポート）。</div></div>; })()}
                    <div className="scrollbar" style={{ maxHeight: 560, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                      {engine.pick.list.map((p) => {
                        const m = engine.ctx.machines.get(p.key);
                        const open = expandedPick[p.key];
                        const items = open ? p.items : p.items.slice(0, 5);
                        return (
                          <div key={p.key} style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 8, padding: "9px 11px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span className="mono" style={{ minWidth: 22, height: 22, lineHeight: "22px", textAlign: "center", borderRadius: 999, padding: p.grade === "SS" ? "0 5px" : 0, fontWeight: 800, color: p.grade === "SS" ? "#fff" : "#12161d", background: GRADE_COLORS[p.grade] }}>{p.grade}</span>
                              <span className="mono" style={{ fontWeight: 700, color: "#e8b34c" }}>{machineLabel(m)}</span>
                              {p.ssReason && <span style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: GRADE_COLORS.SS, borderRadius: 999, padding: "1px 8px" }}>{p.ssReason}</span>}
                              {p.seat && p.seat.tier !== "mid" && <span style={{ fontSize: 11, fontWeight: 700, color: p.seat.tier === "back" ? "#8b93a3" : p.seat.tier === "super" ? "#fff" : "#12161d", background: p.seat.tier === "super" ? "#0ca678" : p.seat.tier === "star" ? "#4fd1c5" : "transparent", border: p.seat.tier === "back" ? "1px solid #3a4150" : "none", borderRadius: 999, padding: "1px 8px" }}>{p.seat.label} {p.seat.reason}</span>}
                              {p.targetEvents && p.targetEvents.length > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: "#12161d", background: "#e8b34c", borderRadius: 999, padding: "1px 8px" }}>🎯 {p.targetEvents.join("、")}の対象</span>}
                              {p.pred !== null && p.pred !== undefined && <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: "#e7e9ee" }}>予想勝率 {Math.round(p.pred * 100)}%</span>}
                              <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: p.points >= 0 ? "#9ece6a" : "#e5697a" }}>{p.points >= 0 ? "+" : ""}{p.points.toFixed(1)}pt</span>
                              {(p.sao ? p.s5 : p.s3) !== null && (p.sao ? p.s5 : p.s3) !== undefined && <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: SLUMP_TAGS[p.slumpTag] ? SLUMP_TAGS[p.slumpTag].c : "#8b93a3" }}>{SLUMP_TAGS[p.slumpTag] ? SLUMP_TAGS[p.slumpTag].t + " " : ""}{p.sao ? "前5日" : "前3日"} {fmtSigned(p.sao ? p.s5 : p.s3)}</span>}
                              {(p.badges || []).map((b) => <span key={b} style={{ fontSize: 11, fontWeight: 700, color: PICK_BADGES[b].c }}>{PICK_BADGES[b].t}</span>)}
                              {p.careerTop && <span style={{ fontSize: 11, fontWeight: 700, color: "#12161d", background: "#c9a227", borderRadius: 999, padding: "1px 8px" }}>🏅通算 機種内1位</span>}
                              {p.modelEst !== null && p.modelEst !== undefined && <span style={{ fontSize: 11, color: "#5a6272" }}>機種の見通し {Math.round(p.modelEst * 100)}%{p.slotAdj ? `・台の補正 ${p.slotAdj > 0 ? "+" : ""}${(p.slotAdj * 100).toFixed(1)}pt（${p.slotWhy.join("・")}）` : ""}・台の点数だけなら{p.ptGrade}</span>}
                              {p.careerTop && <span style={{ fontSize: 11, color: "#c9a227" }}>通算{p.career.n}日・勝率{Math.round(p.career.win * 100)}%・平均{fmtSigned(Math.round(p.career.avg))}（機種内{p.careerTop.of}台の平均より勝率+{Math.round(p.careerTop.diff * 100)}pt。偶然でも起こり得る程度なのでランクには入れていません）</span>}
                              <span style={{ fontSize: 11, color: "#5a6272" }}>前日 <span style={{ color: SYMBOL_COLORS[p.lastSym], fontWeight: 700 }}>{p.lastSym}</span>{p.lastExp && <> ・期待度 <span style={{ color: fiveBandColor(Math.round(p.lastExp.score * 100)) }}>{Math.round(p.lastExp.score * 100)}</span></>}{m && m.recs.length > 0 && m.recs[m.recs.length - 1].sz && <> ・初当たりz <span style={{ color: m.recs[m.recs.length - 1].sz.z >= 1.5 ? "#e5484d" : "#c7cbd4" }}>{m.recs[m.recs.length - 1].sz.z >= 0 ? "+" : ""}{m.recs[m.recs.length - 1].sz.z.toFixed(1)}（4↑{Math.round(m.recs[m.recs.length - 1].sz.p4 * 100)}%）</span></>}{m && m.recs.length > 0 && !m.recs[m.recs.length - 1].sz && m.recs[m.recs.length - 1].setLike != null && <> ・設定っぽさ <span style={{ color: fiveBandColor(m.recs[m.recs.length - 1].setLike) }}>{m.recs[m.recs.length - 1].iri ? "🔥" : m.recs[m.recs.length - 1].mikiri ? "💤" : ""}{m.recs[m.recs.length - 1].setLike}</span></>}</span>
                            </div>
                            {items.length > 0 && (
                              <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 1 }}>
                                {items.map((it) => (
                                  <div key={it.key} className="mono" style={{ fontSize: 11, display: "flex", justifyContent: "space-between", gap: 8, color: "#8b93a3" }}>
                                    <span><span style={{ color: isDayPattern(it.key) ? "#7aa2f7" : "#e8b34c", marginRight: 3 }}>{isDayPattern(it.key) ? "[日]" : "[台]"}</span>{it.label}<span style={{ color: "#5a6272" }}>：過去この条件の予想日の☆〇率 {(it.rate * 100).toFixed(1)}%（n={it.n}）</span></span>
                                    <span style={{ color: it.points >= 0 ? "#9ece6a" : "#e5697a", fontWeight: 700, whiteSpace: "nowrap" }}>{it.points >= 0 ? "+" : ""}{it.points.toFixed(1)}</span>
                                  </div>
                                ))}
                                {p.items.length > 5 && <button style={{ ...S.ghost, alignSelf: "flex-start", marginTop: 4, padding: "2px 8px" }} onClick={() => setExpandedPick((s) => ({ ...s, [p.key]: !open }))}>{open ? "閉じる" : `残り${p.items.length - 5}件を見る`}</button>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>台同士の相関</div>
                  <div style={S.note}>日ごとの差枚が似た動きをする台の組み合わせを探します（相関係数の絶対値が0.4以上、同時データ10日分以上のペアのみ表示）。相関は因果関係を示すものではなく、偶然による見かけ上の一致も含まれる点にご注意ください。</div>
                  {!machineCorrelations.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>目立った相関の組み合わせはまだ見つかっていません。</div> : (
                    <div className="scrollbar" style={{ maxHeight: 300, overflowY: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead><tr><th style={S.th}>台番A</th><th style={S.th}>台番B</th><th style={{ ...S.th, textAlign: "right" }}>相関係数</th><th style={{ ...S.th, textAlign: "right" }}>同時日数</th></tr></thead>
                        <tbody>{machineCorrelations.map((c) => (
                          <tr key={`${c.a.key}-${c.b.key}`} style={{ borderTop: "1px solid #232b37" }}>
                            <td className="mono" style={{ padding: "6px 6px", color: "#c7cbd4" }}>{isMultiModel ? machineLabel(c.a) : c.a.no}</td>
                            <td className="mono" style={{ padding: "6px 6px", color: "#c7cbd4" }}>{isMultiModel ? machineLabel(c.b) : c.b.no}</td>
                            <td className="mono" style={{ padding: "6px 6px", textAlign: "right", fontWeight: 700, color: c.r >= 0 ? "#9ece6a" : "#e5697a" }}>{c.r >= 0 ? "+" : ""}{c.r.toFixed(2)}</td>
                            <td className="mono" style={{ padding: "6px 6px", textAlign: "right", color: "#5a6272" }}>{c.n}日</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div style={{ ...S.card, marginBottom: 0 }}>
                  <div style={S.h}>総差枚しきい値分析（翌日プラスになりやすいライン）</div>
                  <div style={S.note}>選んでいる台ごとに、直近N日間の総差枚が「いくら以上／以下」だと翌日プラスになりやすいかを、このページの全期間データから探します。</div>
                  <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>{[10, 20, 30].map((w) => <button key={w} onClick={() => setAnalysisWindow(w)} style={chipBtn(analysisWindow === w)}>{w}日足</button>)}</div>
                  {!thresholdAnalyses.length ? <div style={{ fontSize: 12, color: "#5a6272" }}>台を選ぶと、ここに分析結果が表示されます。</div> : (
                    <div className="scrollbar" style={{ maxHeight: 420, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
                      {thresholdAnalyses.map((a) => (
                        <div key={a.key} style={{ borderTop: "1px solid #232b37", paddingTop: 10 }}>
                          <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: "#e8b34c", marginBottom: 6 }}>{machineLabel(a.m)}　<span style={{ fontSize: 10, color: "#5a6272", fontWeight: 400 }}>（有効データ {a.validDays}日分・基準勝率{Math.round(a.baseRate * 100)}%）</span></div>
                          {renderThresholdResult(a.overall, "全日", a.nAll, 5)}
                          {renderThresholdResult(a.digit2, "翌日が2のつく日のみ", a.n2, 3)}
                          {renderThresholdResult(a.digit7, "翌日が7のつく日のみ", a.n7, 3)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                  <Collapse flush title={`🧪 学習済みパターン一覧（${engine.learned.weights.size}件）`}>
                    <div style={S.note}>点数の大きい順。n＝過去に当てはまった回数。⚠️は信頼度の低い項目です。</div>
                    <div className="scrollbar" style={{ maxHeight: 360, overflowY: "auto" }}>
                      <table style={{ borderCollapse: "collapse", fontSize: 11, width: "100%" }}>
                        <thead><tr><th style={S.th}>パターン</th><th style={{ ...S.th, textAlign: "right" }}>n</th><th style={{ ...S.th, textAlign: "right" }}>予想日の☆〇率</th><th style={{ ...S.th, textAlign: "right" }}>点数</th></tr></thead>
                        <tbody>{[...engine.learned.weights.values()].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).map((w) => (
                          <tr key={w.key}>
                            <td style={{ ...S.td, whiteSpace: "normal" }}>{w.label}</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right" }}>{w.n}</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right" }}>{(w.rate * 100).toFixed(1)}%</td>
                            <td className="mono" style={{ ...S.td, textAlign: "right", color: w.points >= 0 ? "#9ece6a" : "#e5697a" }}>{w.points >= 0 ? "+" : ""}{w.points.toFixed(1)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </Collapse>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 取り消し（操作履歴） */}
      {unlocked && kv[KEYS.undo].length > 0 && (
        <UndoPanel entries={kv[KEYS.undo]} onRestore={restoreUndo} onDismiss={(id) => commitKV(KEYS.undo, (p) => p.filter((x) => x.id !== id))} />
      )}
    </div>
  );
}

function UndoPanel({ entries, onRestore, onDismiss }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "fixed", right: 14, bottom: 14, zIndex: 50 }}>
      {open && (
        <div style={{ ...S.card, width: 300, maxHeight: 380, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
          <div style={S.h}>🕐 操作履歴（元に戻す）</div>
          {entries.map((e) => (
            <div key={e.id} style={{ background: "#12161d", border: "1px solid #2a323f", borderRadius: 8, padding: "7px 9px", marginTop: 6 }}>
              <div style={{ fontSize: 12 }}>{e.label}</div>
              <div style={{ fontSize: 10, color: "#5a6272", marginBottom: 5 }}>{new Date(e.ts).toLocaleString("ja-JP")}</div>
              <button onClick={() => onRestore(e)} style={{ ...S.btn("#9ece6a"), padding: "3px 10px", fontSize: 11 }}>元に戻す</button>
              <button onClick={() => onDismiss(e.id)} style={{ ...S.ghost, marginLeft: 6, padding: "3px 8px" }}>閉じる</button>
            </div>
          ))}
        </div>
      )}
      <button onClick={() => setOpen((v) => !v)} style={{ float: "right", background: "#1b212b", color: "#c7cbd4", border: "1px solid #2a323f", borderRadius: 999, padding: "9px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>🕐 操作履歴（{entries.length}）</button>
    </div>
  );
}
