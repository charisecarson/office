<?php
// Проверка Plan_Layout::compute() без WordPress: php tools/layout-unit.php
define( 'ABSPATH', __DIR__ );
require __DIR__ . '/../plugin/office-core/includes/class-calendar.php';
require __DIR__ . '/../plugin/office-core/includes/class-plan-layout.php';

use Office\Core\Plan_Layout;

// 2030-01-07 — понедельник. Рабочие дни по 6 ч, суббота и воскресенье выходные.
const MON  = '2030-01-07';
const WEEK = array( 360, 360, 360, 360, 360, 0, 0 );

function e( string $key, array $over = array() ): array {
	return $over + array(
		'key'      => $key,
		'kind'     => 'i' === $key[0] ? 'item' : 'node',
		'id'       => (int) substr( $key, 1 ),
		'title'    => "Задача $key",
		'project'  => 'i' === $key[0] ? null : 'Проект',
		'rank'     => 0,
		'sector'   => 'do',
		'due_on'   => null,
		'estimate' => 60,
		'planned'  => 0,
		'future'   => null,
		'after'    => array(),
		'wait_day' => null,
		'waits'    => array(),
	);
}

function run( array $entries, array $opt = array() ): array {
	return Plan_Layout::compute(
		$opt + array(
			'start'   => MON,
			'days'    => Plan_Layout::HORIZON,
			'limits'  => WEEK,
			'reserve' => 0,
			'load'    => array(),
			'entries' => $entries,
		)
	);
}

// День и длительность блоков по ключу: «день/минуты», части через запятую.
function at( array $r, string $key ): string {
	$parts = array_filter( $r['blocks'], static fn( $b ) => $b['key'] === $key );
	return implode( ',', array_map( static fn( $b ) => substr( $b['day'], 5 ) . '/' . ( $b['duration_min'] ?? '-' ), $parts ) );
}
function notes( array $r, string $key ): string {
	foreach ( $r['blocks'] as $b ) {
		if ( $b['key'] === $key ) {
			return implode( ',', $b['notes'] );
		}
	}
	return '?';
}
function unfit( array $r, string $key ): ?string {
	foreach ( $r['unfit'] as $u ) {
		if ( $u['key'] === $key ) {
			return $u['reason'];
		}
	}
	return null;
}

$fail  = 0;
$total = 0;
function ok( string $name, bool $cond, $got = null ): void {
	global $fail, $total;
	++$total;
	if ( ! $cond ) {
		++$fail;
		echo "FAIL $name" . ( null === $got ? '' : ': ' . json_encode( $got, JSON_UNESCAPED_UNICODE ) ) . "\n";
	}
}

// Переполнение дня: третья задача по 4 ч уходит на следующий свободный день, мелкая заполняет остаток.
$r = run( array( e( 'n1', array( 'estimate' => 240 ) ), e( 'n2', array( 'estimate' => 240, 'rank' => 1 ) ), e( 'n3', array( 'estimate' => 240, 'rank' => 2 ) ), e( 'n4', array( 'estimate' => 120, 'rank' => 3 ) ) ) );
ok( 'переполнение: 4 ч + 4 ч в разные дни', at( $r, 'n1' ) === '01-07/240' && at( $r, 'n2' ) === '01-08/240' && at( $r, 'n3' ) === '01-09/240', $r['blocks'] );
ok( 'переполнение: 2 ч в остаток первого дня', at( $r, 'n4' ) === '01-07/120', at( $r, 'n4' ) );

// Выходные: с пятницы по 5 ч — вторая задача в понедельник.
$r = run( array( e( 'n1', array( 'estimate' => 300 ) ), e( 'n2', array( 'estimate' => 300, 'rank' => 1 ) ) ), array( 'start' => '2030-01-11' ) );
ok( 'выходные пропускаются', at( $r, 'n1' ) === '01-11/300' && at( $r, 'n2' ) === '01-14/300', $r['blocks'] );

// Срок: успевает — не позже срока; не успевает — как можно раньше после срока с пометкой.
$load = array(
	MON          => array( array( null, 360 ) ),
	'2030-01-08' => array( array( null, 300 ) ),
);
$r    = run( array( e( 'n1', array( 'estimate' => 120, 'due_on' => '2030-01-08' ) ), e( 'n2', array( 'estimate' => 60, 'due_on' => '2030-01-08' ) ) ), array( 'load' => $load ) );
ok( 'срок: не помещается до срока — после срока', at( $r, 'n1' ) === '01-09/120' && notes( $r, 'n1' ) === 'late', array( at( $r, 'n1' ), notes( $r, 'n1' ) ) );
ok( 'срок: помещается — в день срока без пометки', at( $r, 'n2' ) === '01-08/60' && notes( $r, 'n2' ) === '', array( at( $r, 'n2' ), notes( $r, 'n2' ) ) );
$r = run( array( e( 'n1', array( 'due_on' => '2030-01-01' ) ) ) );
ok( 'срок в прошлом: первый день с пометкой', at( $r, 'n1' ) === '01-07/60' && notes( $r, 'n1' ) === 'late', $r['blocks'] );
$r = run( array( e( 'n1', array( 'estimate' => 300, 'rank' => 0 ) ), e( 'n2', array( 'estimate' => 120, 'rank' => 1, 'due_on' => '2030-01-09' ) ) ) );
ok( 'срок: позже по порядку, но до срока есть место', at( $r, 'n2' ) === '01-08/120', at( $r, 'n2' ) );

// Связи: зависимая не раньше дня предшественника, даже если стоит раньше по порядку.
$r = run( array( e( 'n2', array( 'after' => array( 'n1' ) ) ), e( 'n9', array( 'estimate' => 360, 'rank' => 1 ) ), e( 'n1', array( 'estimate' => 360, 'rank' => 2 ) ) ) );
ok( 'связь: предшественник раскладывается раньше и берёт место зависимой', at( $r, 'n1' ) === '01-07/360' && at( $r, 'n9' ) === '01-09/360', $r['blocks'] );
ok( 'связь: зависимая не раньше дня предшественника', at( $r, 'n2' ) === '01-08/60', at( $r, 'n2' ) );
$r = run( array( e( 'n1', array( 'estimate' => 2000000 ) ), e( 'n2', array( 'after' => array( 'n1' ) ) ) ) );
ok( 'связь: предшественник не поместился — зависимая тоже', unfit( $r, 'n1' ) === 'room' && unfit( $r, 'n2' ) === 'after', $r['unfit'] );
$r = run( array( e( 'n1', array( 'wait_day' => '2030-01-10' ) ) ) );
ok( 'связь: предшественник уже в календаре — не раньше его дня', at( $r, 'n1' ) === '01-10/60', $r['blocks'] );
$r = run( array( e( 'n1', array( 'waits' => array( 'Чужая' ) ) ) ) );
ok( 'связь: несделанный предшественник без блоков — пометка', $r['blocks'][0]['waits'] === array( 'Чужая' ), $r['blocks'] );

// Уже стоящие блоки: параллельные считаются один раз, их не двигают.
$load = array( MON => array( array( 600, 120 ), array( 600, 120 ) ) );
$r    = run( array( e( 'n1', array( 'estimate' => 240 ) ) ), array( 'load' => $load ) );
ok( 'параллельные блоки — загрузка 2 ч, 4 ч помещаются', at( $r, 'n1' ) === '01-07/240', $r['blocks'] );
$load = array( MON => array( array( 600, 120 ), array( 720, 120 ) ) );
$r    = run( array( e( 'n1', array( 'estimate' => 240 ) ) ), array( 'load' => $load ) );
ok( 'последовательные блоки — 4 ч, 4 ч не помещаются', at( $r, 'n1' ) === '01-08/240', $r['blocks'] );

// Без оценки: блок без длительности, в загрузку не входит.
$r = run( array( e( 'n1', array( 'estimate' => null ) ), e( 'n2', array( 'estimate' => 360, 'rank' => 1 ) ) ) );
ok( 'без оценки: блок без длительности с пометкой', at( $r, 'n1' ) === '01-07/-' && notes( $r, 'n1' ) === 'no_estimate', $r['blocks'] );
ok( 'без оценки в загрузку не входит', at( $r, 'n2' ) === '01-07/360', $r['blocks'] );

// Длиннее дня: по частям в рабочие дни, через выходные.
$r = run( array( e( 'n1', array( 'estimate' => 1000 ) ) ), array( 'start' => '2030-01-10' ) );
ok( 'многодневная: 6 ч + 6 ч + 4 ч 40 мин через выходные', at( $r, 'n1' ) === '01-10/360,01-11/360,01-14/280', at( $r, 'n1' ) );
ok( 'многодневная: номер части и число частей', array_column( $r['blocks'], 'part' ) === array( 1, 2, 3 ) && $r['blocks'][0]['parts'] === 3, $r['blocks'] );
$load = array( MON => array( array( null, 300 ) ) );
$r    = run( array( e( 'n1', array( 'estimate' => 400 ) ) ), array( 'load' => $load ) );
ok( 'многодневная: начинает в остатке первого дня', at( $r, 'n1' ) === '01-07/60,01-08/340', at( $r, 'n1' ) );
$load = array( MON => array( array( null, 353 ) ) );
$r    = run( array( e( 'n1', array( 'estimate' => 400 ) ) ), array( 'load' => $load ) );
ok( 'многодневная: огрызок меньше 15 минут не ставится', at( $r, 'n1' ) === '01-08/360,01-09/40', at( $r, 'n1' ) );

// Резерв уменьшает ёмкость дня.
$r = run( array( e( 'n1', array( 'estimate' => 300 ) ), e( 'n2', array( 'estimate' => 330, 'rank' => 1 ) ) ), array( 'reserve' => 60 ) );
ok( 'резерв: 5 ч в день', at( $r, 'n1' ) === '01-07/300', $r['blocks'] );
ok( 'резерв: 5 ч 30 мин длиннее дня — делится', at( $r, 'n2' ) === '01-08/300,01-09/30', at( $r, 'n2' ) );

// Повторный запуск: задача с будущим блоком не раскладывается, оценка уже распределена — тоже.
$r = run( array( e( 'n1', array( 'future' => '2030-01-09' ) ), e( 'n2', array( 'estimate' => 120, 'planned' => 120 ) ), e( 'n3', array( 'estimate' => 120, 'planned' => 60 ) ) ) );
ok( 'повтор: будущий блок — «Уже в календаре»', 'future' === $r['placed'][0]['reason'] && '2030-01-09' === $r['placed'][0]['day'] && '' === at( $r, 'n1' ), $r['placed'] );
ok( 'повтор: оценка распределена — без нового блока', 'spent' === $r['placed'][1]['reason'] && '' === at( $r, 'n2' ), $r['placed'] );
ok( 'повтор: остаток оценки', at( $r, 'n3' ) === '01-07/60', at( $r, 'n3' ) );

// Горизонт 8 недель: дальше блоков нет, остальное — «Не поместилось».
$many = array();
for ( $i = 1; $i <= 45; $i++ ) {
	$many[] = e( "n$i", array( 'estimate' => 360, 'rank' => $i ) );
}
$r    = run( $many );
$days = array_unique( array_column( $r['blocks'], 'day' ) );
ok( 'горизонт: 40 рабочих дней за 8 недель', count( $r['blocks'] ) === 40 && max( $days ) <= '2030-03-03', array( count( $r['blocks'] ), max( $days ) ) );
ok( 'горизонт: 5 задач не поместились', count( $r['unfit'] ) === 5 && 'room' === $r['unfit'][0]['reason'], $r['unfit'] );
$r = run( array( e( 'n1' ) ), array( 'limits' => array( 0, 0, 0, 0, 0, 0, 0 ) ) );
ok( 'нет рабочих дней', unfit( $r, 'n1' ) === 'no_days', $r );

// Порядок: строки мастера, внутри строки — срок, затем оценка.
$r = run(
	array(
		e( 'n1', array( 'rank' => 1, 'estimate' => 360 ) ),
		e( 'n2', array( 'rank' => 0, 'estimate' => 360 ) ),
		e( 'n3', array( 'rank' => 0, 'estimate' => 300, 'due_on' => '2030-02-01' ) ),
		e( 'n4', array( 'rank' => 0, 'estimate' => 240, 'due_on' => '2030-02-01' ) ),
	)
);
ok( 'порядок: срок, затем меньшая оценка, затем без срока, затем следующая строка', array_column( $r['blocks'], 'key' ) === array( 'n4', 'n3', 'n2', 'n1' ), array_column( $r['blocks'], 'key' ) );

// «Можно отложить»: блок предложен, но не отмечен.
$r = run( array( e( 'i5', array( 'sector' => 'drop' ) ) ) );
ok( '«Можно отложить» не отмечено', false === $r['blocks'][0]['on'] && 'item' === $r['blocks'][0]['kind'], $r['blocks'] );

echo $fail ? "Провалено: $fail из $total\n" : "Все $total проверок прошли\n";
exit( $fail ? 1 : 0 );
