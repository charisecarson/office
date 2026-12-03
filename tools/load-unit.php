<?php
// Проверка Calendar::load_minutes() без WordPress: php tools/load-unit.php
define( 'ABSPATH', __DIR__ );
require __DIR__ . '/../plugin/office-core/includes/class-calendar.php';

use Office\Core\Calendar;

$cases = array(
	'пусто'                          => array( array(), 0 ),
	'один блок'                      => array( array( array( 600, 60 ) ), 60 ),
	'два по 4 ч в одно время'        => array( array( array( 600, 240 ), array( 600, 240 ) ), 240 ),
	'пересечение 10–14 и 12–16'      => array( array( array( 600, 240 ), array( 720, 240 ) ), 360 ),
	'вложенность 10–16 и 11–12'      => array( array( array( 600, 360 ), array( 660, 60 ) ), 360 ),
	'касание 10–11 и 11–12'          => array( array( array( 600, 60 ), array( 660, 60 ) ), 120 ),
	'зазор 10–11 и 12–13'            => array( array( array( 600, 60 ), array( 720, 60 ) ), 120 ),
	'порядок не важен'               => array( array( array( 720, 240 ), array( 600, 240 ) ), 360 ),
	'цепочка 10–12, 11–13, 12:30–14' => array( array( array( 600, 120 ), array( 660, 120 ), array( 750, 90 ) ), 240 ),
	'без времени суммируются'        => array( array( array( null, 30 ), array( null, 45 ) ), 75 ),
	'без времени и со временем'      => array( array( array( null, 30 ), array( 600, 60 ), array( 600, 60 ) ), 90 ),
	'без длительности не входит'     => array( array( array( 600, null ), array( null, null ), array( 660, 0 ) ), 0 ),
	'конец ограничен 24:00'          => array( array( array( 1380, 240 ) ), 60 ),
	'два блока у полуночи'           => array( array( array( 1380, 240 ), array( 1400, 100 ) ), 60 ),
	'строки из базы'                 => array( array( array( '600', '60' ), array( '600', '60' ), array( null, '15' ) ), 75 ),
);

$fail = 0;
foreach ( $cases as $name => list( $slots, $want ) ) {
	$got = Calendar::load_minutes( $slots );
	if ( $got !== $want ) {
		++$fail;
		echo "FAIL $name: $got вместо $want\n";
	}
}
$parallel = array(
	'пусто'                      => array( array(), 0 ),
	'один блок'                  => array( array( array( 600, 60 ) ), 0 ),
	'два по 4 ч в одно время'    => array( array( array( 600, 240 ), array( 600, 240 ) ), 240 ),
	'пересечение 10–14 и 12–16'  => array( array( array( 600, 240 ), array( 720, 240 ) ), 120 ),
	'касание'                    => array( array( array( 600, 60 ), array( 660, 60 ) ), 0 ),
	'три дела, наложение 10–12'  => array( array( array( 600, 120 ), array( 600, 120 ), array( 600, 120 ) ), 120 ),
	'три дела цепочкой'          => array( array( array( 600, 90 ), array( 630, 120 ), array( 660, 60 ), array( 840, 120 ) ), 90 ),
	'без времени не накладываются' => array( array( array( null, 30 ), array( null, 45 ), array( 600, 60 ) ), 0 ),
	'без длительности'           => array( array( array( 600, null ), array( 600, 0 ) ), 0 ),
	'конец ограничен 24:00'      => array( array( array( 1380, 240 ), array( 1400, 100 ) ), 40 ),
	'строки из базы'             => array( array( array( '600', '60' ), array( '630', '60' ) ), 30 ),
);
foreach ( $parallel as $name => list( $slots, $want ) ) {
	$got = Calendar::parallel_minutes( $slots );
	if ( $got !== $want ) {
		++$fail;
		echo "FAIL параллельно: $name: $got вместо $want\n";
	}
}
$total = count( $cases ) + count( $parallel );
echo $fail ? "Провалено: $fail\n" : 'Все ' . $total . " проверок прошли\n";
exit( $fail ? 1 : 0 );
