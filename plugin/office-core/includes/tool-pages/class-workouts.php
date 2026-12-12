<?php
/**
 * Страница «Трекер тренировок»: шаблоны, активная тренировка со смешанными блоками, история, прогресс и замеры тела.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Данные хранятся значениями страницы (tool_values), ключ => строка:
 *   cfg.title — название страницы (1–120); cfg.tab — название вкладки (1–30); cfg.icon — значок из Tools::ICONS (по умолчанию timer);
 *   cfg.goal — цель тренировок в неделю (1–14, по умолчанию 3);
 *   cfg.step — шаг веса по умолчанию в кг (0.5, 1, 2.5, 5; по умолчанию 2.5);
 *   cfg.rest — таймер отдыха по умолчанию в секундах (15–600; по умолчанию 90);
 *   tpl.<id> — шаблон тренировки, JSON {n название, c цвет 1–6, o порядок, b блоки [{n, k wr|rp|tm|dt, s?, r?, sets?, w?, p?, t?, d?}]};
 *   wkt.<id> — завершённая тренировка, JSON {d дата ГГГГ-ММ-ДД, n название, m длительность мин, tpl? id шаблона, f? easy|norm|hard, g? [теги], x? заметка, b блоки [{n, k, s?, sets [{w?, r?, t?, d?, ok 0|1}]}]};
 *   frz.<ГГГГ-Wнн> — заморозка недели («1» или причина до 80 знаков);
 *   body.<id> — замер тела, JSON {d дата, w? вес кг, wa? талия, ch? грудь, hi? бёдра, ar? рука, th? бедро, x? заметка}.
 */
class Workouts extends Tool_Page {

	public const TPL_MAX  = 50;
	public const WKT_MAX  = 2000;
	public const BODY_MAX = 500;
	public const FRZ_MAX  = 200;

	public const BLOCKS_MAX = 40;
	public const SETS_MAX   = 30;
	public const TAGS_MAX   = 8;
	public const COLORS     = 6;

	public const KINDS = array( 'wr', 'rp', 'tm', 'dt' );
	public const FEELS = array( 'easy', 'norm', 'hard' );
	public const STEPS = array( '0.5', '1', '2.5', '5' );

	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'workouts';
	}

	public function title(): string {
		return 'Трекер тренировок';
	}

	public function note(): string {
		return 'Шаблоны и смешанные тренировки, запись с телефона, графики прогресса и замеры тела';
	}

	public function icon(): string {
		return 'timer';
	}

	/**
	 * Ключ: [семейство, id]. null — не подходит.
	 *
	 * @param string $key Ключ.
	 * @return array{0:string,1:string}|null
	 */
	public static function split_key( string $key ): ?array {
		if ( 1 === preg_match( '/^cfg\.(title|tab|icon|goal|step|rest)\z/D', $key, $m ) ) {
			return array( 'cfg', $m[1] );
		}
		if ( 1 === preg_match( '/^(tpl|wkt|body)\.([a-z0-9]{4,16})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2] );
		}
		if ( 1 === preg_match( '/^frz\.(\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))\z/D', $key, $m ) ) {
			return array( 'frz', $m[1] );
		}
		return null;
	}

	public function valid_key( string $key ): bool {
		return null !== self::split_key( $key );
	}

	private static function line( $value, int $max ): string {
		return mb_substr( trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( is_string( $value ) ? $value : '' ) ) ), 0, $max );
	}

	private static function day_ok( $day ): bool {
		return is_string( $day ) && 1 === preg_match( '/^(\d{4})-(\d{2})-(\d{2})\z/D', $day, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) && $day >= '2020-01-01';
	}

	private static function int_in( $value, int $min, int $max ): ?int {
		if ( is_string( $value ) && 1 === preg_match( '/^(0|[1-9][0-9]{0,8})\z/D', $value ) ) {
			$value = (int) $value;
		}
		return is_int( $value ) && $value >= $min && $value <= $max ? $value : null;
	}

	private static function num_in( $value, float $min, float $max, int $scale = 2 ): ?float {
		if ( is_string( $value ) ) {
			$value = str_replace( ',', '.', trim( $value ) );
			if ( '' === $value || 1 !== preg_match( '/^\d+(?:\.\d{1,4})?\z/D', $value ) ) {
				return null;
			}
			$value = (float) $value;
		} elseif ( is_int( $value ) ) {
			$value = (float) $value;
		}
		if ( ! is_float( $value ) || ! is_finite( $value ) || $value < $min || $value > $max ) {
			return null;
		}
		return round( $value, $scale );
	}

	private static function step_norm( $value ): ?string {
		if ( is_int( $value ) || is_float( $value ) ) {
			$value = (string) $value;
		}
		if ( ! is_string( $value ) ) {
			return null;
		}
		$value = str_replace( ',', '.', trim( $value ) );
		if ( '1.0' === $value ) {
			$value = '1';
		} elseif ( '5.0' === $value ) {
			$value = '5';
		}
		return in_array( $value, self::STEPS, true ) ? $value : null;
	}

	/**
	 * JSON-объект из значения.
	 *
	 * @param string $value JSON.
	 * @return array<string,mixed>|null
	 */
	private static function object( string $value ): ?array {
		$in = json_decode( $value, true, 8 );
		return is_array( $in ) && ! array_is_list( $in ) ? $in : null;
	}

	private static function encode( array $data ): string {
		return (string) wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	}

	public function clean_value( string $key, string $value ) {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return Db::bad( 'office_tool_key', 'Ключ не подходит этой странице.' );
		}
		switch ( $split[0] ) {
			case 'cfg':
				return $this->clean_cfg( $split[1], $value );
			case 'tpl':
				return $this->clean_tpl( $value );
			case 'wkt':
				return $this->clean_wkt( $value );
			case 'frz':
				return $this->clean_frz( $value );
		}
		return $this->clean_body( $value );
	}

	private function clean_cfg( string $field, string $value ) {
		if ( 'icon' === $field ) {
			return $this->clean_icon( $value );
		}
		if ( 'title' === $field ) {
			$text = self::line( $value, 121 );
			return '' !== $text && Text::length( $text ) <= 120 ? $text : Db::bad( 'office_tool_value', 'Название страницы: от 1 до 120 знаков.' );
		}
		if ( 'tab' === $field ) {
			$text = self::line( $value, 31 );
			$text = trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( $value ) ) );
			return '' !== $text ? $text : Db::bad( 'office_tool_value', 'Название вкладки не может быть пустым.' );
		}
		if ( 'goal' === $field ) {
			$n = self::int_in( $value, 1, 14 );
			return null !== $n ? (string) $n : Db::bad( 'office_tool_value', 'Цель на неделю: целое число от 1 до 14.' );
		}
		if ( 'step' === $field ) {
			$s = self::step_norm( $value );
			return null !== $s ? $s : Db::bad( 'office_tool_value', 'Шаг веса: 0.5, 1, 2.5 или 5 кг.' );
		}
		$r = self::int_in( $value, 15, 600 );
		return null !== $r ? (string) $r : Db::bad( 'office_tool_value', 'Таймер отдыха: от 15 до 600 секунд.' );
	}

	private function clean_frz( string $value ) {
		$text = self::line( $value, 81 );
		if ( '' === $text ) {
			return '1';
		}
		return Text::length( $text ) <= 80 ? $text : Db::bad( 'office_tool_value', 'Заморозка недели: причина не длиннее 80 знаков.' );
	}

	private function clean_tpl( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Шаблон: неверный формат.' );
		}
		$name  = self::line( $in['n'] ?? '', 81 );
		$color = self::int_in( $in['c'] ?? 1, 1, self::COLORS );
		$order = self::int_in( $in['o'] ?? 0, 0, 99999 );
		if ( '' === $name || Text::length( $name ) > 80 || null === $color || null === $order ) {
			return Db::bad( 'office_tool_value', 'Шаблон: название от 1 до 80 знаков, цвет от 1 до 6.' );
		}
		$blocks_in = $in['b'] ?? array();
		if ( ! is_array( $blocks_in ) || ! array_is_list( $blocks_in ) || count( $blocks_in ) > self::BLOCKS_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Шаблон: упражнений не больше %d.', self::BLOCKS_MAX ) );
		}
		$blocks = array();
		foreach ( $blocks_in as $b ) {
			if ( ! is_array( $b ) ) {
				return Db::bad( 'office_tool_value', 'Шаблон: неверный формат упражнения.' );
			}
			$bn = self::line( $b['n'] ?? '', 81 );
			$bk = $b['k'] ?? '';
			if ( '' === $bn || Text::length( $bn ) > 80 || ! is_string( $bk ) || ! in_array( $bk, self::KINDS, true ) ) {
				return Db::bad( 'office_tool_value', 'Шаблон: у упражнения нужно название (до 80 знаков) и формат (wr, rp, tm или dt).' );
			}
			$item = array(
				'n' => $bn,
				'k' => $bk,
			);
			if ( isset( $b['s'] ) && '' !== $b['s'] ) {
				$s = self::step_norm( $b['s'] );
				if ( null === $s ) {
					return Db::bad( 'office_tool_value', 'Шаблон: шаг веса 0.5, 1, 2.5 или 5.' );
				}
				$item['s'] = $s;
			}
			if ( isset( $b['r'] ) && '' !== $b['r'] ) {
				$r = self::int_in( $b['r'], 0, 600 );
				if ( null === $r ) {
					return Db::bad( 'office_tool_value', 'Шаблон: отдых от 0 до 600 секунд.' );
				}
				if ( $r > 0 ) {
					$item['r'] = $r;
				}
			}
			if ( isset( $b['sets'] ) && '' !== $b['sets'] ) {
				$sets = self::int_in( $b['sets'], 1, 20 );
				if ( null === $sets ) {
					return Db::bad( 'office_tool_value', 'Шаблон: число подходов от 1 до 20.' );
				}
				$item['sets'] = $sets;
			}
			if ( isset( $b['w'] ) && '' !== $b['w'] ) {
				$w = self::num_in( $b['w'], 0, 999, 2 );
				if ( null === $w ) {
					return Db::bad( 'office_tool_value', 'Шаблон: вес от 0 до 999 кг.' );
				}
				$item['w'] = $w;
			}
			if ( isset( $b['p'] ) && '' !== $b['p'] ) {
				$p = self::int_in( $b['p'], 0, 999 );
				if ( null === $p ) {
					return Db::bad( 'office_tool_value', 'Шаблон: повторения от 0 до 999.' );
				}
				$item['p'] = $p;
			}
			if ( isset( $b['t'] ) && '' !== $b['t'] ) {
				$t = self::int_in( $b['t'], 0, 86400 );
				if ( null === $t ) {
					return Db::bad( 'office_tool_value', 'Шаблон: время от 0 до 86400 секунд.' );
				}
				$item['t'] = $t;
			}
			if ( isset( $b['d'] ) && '' !== $b['d'] ) {
				$d = self::num_in( $b['d'], 0, 500, 3 );
				if ( null === $d ) {
					return Db::bad( 'office_tool_value', 'Шаблон: дистанция от 0 до 500 км.' );
				}
				$item['d'] = $d;
			}
			$blocks[] = $item;
		}
		$json = self::encode(
			array(
				'n' => $name,
				'c' => $color,
				'o' => $order,
				'b' => $blocks,
			)
		);
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Шаблон слишком длинный: сократи число упражнений.' );
	}

	private function clean_wkt( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Тренировка: неверный формат.' );
		}
		$day = $in['d'] ?? '';
		if ( ! self::day_ok( $day ) || $day > gmdate( 'Y-m-d', time() + 172800 ) ) {
			return Db::bad( 'office_tool_value', 'Тренировка: дата ГГГГ-ММ-ДД с 2020 года не позже завтрашнего дня.' );
		}
		$name = self::line( $in['n'] ?? '', 81 );
		if ( '' === $name || Text::length( $name ) > 80 ) {
			return Db::bad( 'office_tool_value', 'Тренировка: название от 1 до 80 знаков.' );
		}
		$dur = self::int_in( $in['m'] ?? 0, 0, 1440 );
		if ( null === $dur ) {
			return Db::bad( 'office_tool_value', 'Тренировка: длительность от 0 до 1440 минут.' );
		}
		$out = array(
			'd' => $day,
			'n' => $name,
			'm' => $dur,
		);
		if ( isset( $in['tpl'] ) && '' !== $in['tpl'] ) {
			if ( ! is_string( $in['tpl'] ) || 1 !== preg_match( '/^[a-z0-9]{4,16}\z/D', $in['tpl'] ) ) {
				return Db::bad( 'office_tool_value', 'Тренировка: неверный идентификатор шаблона.' );
			}
			$out['tpl'] = $in['tpl'];
		}
		if ( isset( $in['f'] ) && '' !== $in['f'] ) {
			if ( ! is_string( $in['f'] ) || ! in_array( $in['f'], self::FEELS, true ) ) {
				return Db::bad( 'office_tool_value', 'Тренировка: самочувствие — easy, norm или hard.' );
			}
			$out['f'] = $in['f'];
		}
		if ( isset( $in['g'] ) && array() !== $in['g'] ) {
			if ( ! is_array( $in['g'] ) || ! array_is_list( $in['g'] ) || count( $in['g'] ) > self::TAGS_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Тренировка: тегов не больше %d.', self::TAGS_MAX ) );
			}
			$tags = array();
			$seen = array();
			foreach ( $in['g'] as $tag ) {
				$clean_tag = self::line( $tag, 31 );
				if ( '' === $clean_tag || Text::length( $clean_tag ) > 30 ) {
					return Db::bad( 'office_tool_value', 'Тренировка: тег от 1 до 30 знаков.' );
				}
				$low = mb_strtolower( $clean_tag );
				if ( ! isset( $seen[ $low ] ) ) {
					$seen[ $low ] = true;
					$tags[]       = $clean_tag;
				}
			}
			if ( $tags ) {
				$out['g'] = $tags;
			}
		}
		if ( isset( $in['x'] ) && '' !== $in['x'] ) {
			if ( ! is_string( $in['x'] ) ) {
				return Db::bad( 'office_tool_value', 'Тренировка: заметка должна быть строкой.' );
			}
			$note = trim( Tools::plain( $in['x'] ) );
			if ( Text::length( $note ) > 1000 ) {
				return Db::bad( 'office_tool_value', 'Тренировка: заметка не длиннее 1000 знаков.' );
			}
			if ( '' !== $note ) {
				$out['x'] = $note;
			}
		}

		$blocks_in = $in['b'] ?? array();
		if ( ! is_array( $blocks_in ) || ! array_is_list( $blocks_in ) || count( $blocks_in ) > self::BLOCKS_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Тренировка: упражнений не больше %d.', self::BLOCKS_MAX ) );
		}
		$blocks = array();
		foreach ( $blocks_in as $b ) {
			if ( ! is_array( $b ) ) {
				return Db::bad( 'office_tool_value', 'Тренировка: неверный формат упражнения.' );
			}
			$bn = self::line( $b['n'] ?? '', 81 );
			$bk = $b['k'] ?? '';
			if ( '' === $bn || Text::length( $bn ) > 80 || ! is_string( $bk ) || ! in_array( $bk, self::KINDS, true ) ) {
				return Db::bad( 'office_tool_value', 'Тренировка: у упражнения нужно название (до 80 знаков) и формат (wr, rp, tm или dt).' );
			}
			$sets_in = $b['sets'] ?? array();
			if ( ! is_array( $sets_in ) || ! array_is_list( $sets_in ) || count( $sets_in ) > self::SETS_MAX ) {
				return Db::bad( 'office_tool_value', sprintf( 'Тренировка: подходов в упражнении не больше %d.', self::SETS_MAX ) );
			}
			$sets = array();
			foreach ( $sets_in as $set ) {
				if ( ! is_array( $set ) ) {
					return Db::bad( 'office_tool_value', 'Тренировка: неверный формат подхода.' );
				}
				$ok = self::int_in( $set['ok'] ?? 1, 0, 1 );
				if ( null === $ok ) {
					return Db::bad( 'office_tool_value', 'Тренировка: отметка подхода — 0 или 1.' );
				}
				if ( 'wr' === $bk ) {
					$w = self::num_in( $set['w'] ?? 0, 0, 999, 2 );
					$r = self::int_in( $set['r'] ?? 0, 0, 999 );
					if ( null === $w || null === $r ) {
						return Db::bad( 'office_tool_value', 'Подход: вес 0–999 кг, повторения 0–999.' );
					}
					$sets[] = array(
						'w'  => $w,
						'r'  => $r,
						'ok' => $ok,
					);
				} elseif ( 'rp' === $bk ) {
					$r = self::int_in( $set['r'] ?? 0, 0, 999 );
					if ( null === $r ) {
						return Db::bad( 'office_tool_value', 'Подход: повторения 0–999.' );
					}
					$sets[] = array(
						'r'  => $r,
						'ok' => $ok,
					);
				} elseif ( 'tm' === $bk ) {
					$t = self::int_in( $set['t'] ?? 0, 0, 86400 );
					if ( null === $t ) {
						return Db::bad( 'office_tool_value', 'Подход: время от 0 до 86400 секунд.' );
					}
					$sets[] = array(
						't'  => $t,
						'ok' => $ok,
					);
				} else {
					$d = self::num_in( $set['d'] ?? 0, 0, 500, 3 );
					$t = self::int_in( $set['t'] ?? 0, 0, 86400 );
					if ( null === $d || null === $t ) {
						return Db::bad( 'office_tool_value', 'Подход: дистанция 0–500 км, время 0–86400 секунд.' );
					}
					$sets[] = array(
						'd'  => $d,
						't'  => $t,
						'ok' => $ok,
					);
				}
			}
			$item = array(
				'n'    => $bn,
				'k'    => $bk,
				'sets' => $sets,
			);
			if ( isset( $b['s'] ) && '' !== $b['s'] ) {
				$s = self::step_norm( $b['s'] );
				if ( null !== $s ) {
					$item['s'] = $s;
				}
			}
			$blocks[] = $item;
		}
		$out['b'] = $blocks;
		$json     = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Тренировка слишком длинная: сократи заметку или число подходов.' );
	}

	private function clean_body( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Замер тела: неверный формат.' );
		}
		$day = $in['d'] ?? '';
		if ( ! self::day_ok( $day ) || $day > gmdate( 'Y-m-d', time() + 172800 ) ) {
			return Db::bad( 'office_tool_value', 'Замер тела: дата ГГГГ-ММ-ДД с 2020 года не позже завтрашнего дня.' );
		}
		$out = array( 'd' => $day );
		$has = false;
		if ( isset( $in['w'] ) && '' !== $in['w'] ) {
			$w = self::num_in( $in['w'], 20, 350, 1 );
			if ( null === $w ) {
				return Db::bad( 'office_tool_value', 'Замер тела: вес от 20 до 350 кг.' );
			}
			$out['w'] = $w;
			$has      = true;
		}
		foreach ( array( 'wa', 'ch', 'hi', 'ar', 'th' ) as $k ) {
			if ( isset( $in[ $k ] ) && '' !== $in[ $k ] ) {
				$v = self::num_in( $in[ $k ], 10, 300, 1 );
				if ( null === $v ) {
					return Db::bad( 'office_tool_value', 'Замер тела: обхват от 10 до 300 см.' );
				}
				$out[ $k ] = $v;
				$has       = true;
			}
		}
		if ( ! $has ) {
			return Db::bad( 'office_tool_value', 'Замер тела: укажи вес или хотя бы один обхват.' );
		}
		if ( isset( $in['x'] ) && '' !== $in['x'] ) {
			$note = self::line( $in['x'], 201 );
			if ( Text::length( $note ) > 200 ) {
				return Db::bad( 'office_tool_value', 'Замер тела: заметка не длиннее 200 знаков.' );
			}
			if ( '' !== $note ) {
				$out['x'] = $note;
			}
		}
		return self::encode( $out );
	}

	public function check_write( array $writes, array $stored ): ?\WP_Error {
		$final = array_fill_keys( array_map( 'strval', $stored ), true );
		foreach ( $writes as $key => $value ) {
			if ( null === $value ) {
				unset( $final[ (string) $key ] );
			} else {
				$final[ (string) $key ] = true;
			}
		}
		$counts = array(
			'tpl'  => 0,
			'wkt'  => 0,
			'body' => 0,
			'frz'  => 0,
		);
		foreach ( array_keys( $final ) as $key ) {
			$split = self::split_key( (string) $key );
			if ( $split && isset( $counts[ $split[0] ] ) ) {
				++$counts[ $split[0] ];
			}
		}
		$limits = array(
			'tpl'  => array( self::TPL_MAX, 'Шаблонов не больше %d.' ),
			'wkt'  => array( self::WKT_MAX, 'Тренировок не больше %d.' ),
			'body' => array( self::BODY_MAX, 'Замеров тела не больше %d.' ),
			'frz'  => array( self::FRZ_MAX, 'Заморозок недель не больше %d.' ),
		);
		foreach ( $limits as $family => $limit ) {
			if ( $counts[ $family ] > $limit[0] ) {
				return Db::bad( 'office_tool_full', sprintf( $limit[1], $limit[0] ) );
			}
		}
		return null;
	}

	public function describe( string $key, string $value ): array {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return array( $key, $value );
		}
		$data = self::object( $value ) ?? array();
		switch ( $split[0] ) {
			case 'cfg':
				$labels = array(
					'title' => 'Название страницы',
					'tab'   => 'Название вкладки',
					'icon'  => 'Значок вкладки',
					'goal'  => 'Цель тренировок в неделю',
					'step'  => 'Шаг веса по умолчанию, кг',
					'rest'  => 'Таймер отдыха по умолчанию, сек',
				);
				return array( $labels[ $split[1] ], $value );
			case 'tpl':
				$cnt = is_array( $data['b'] ?? null ) ? count( $data['b'] ) : 0;
				return array( 'Шаблон', trim( ( $data['n'] ?? '' ) . ' (' . $cnt . ' упр.)' ) );
			case 'wkt':
				$dur = (int) ( $data['m'] ?? 0 );
				return array( 'Тренировка', trim( ( $data['d'] ?? '' ) . ' · ' . ( $data['n'] ?? '' ) . ( $dur ? ' · ' . $dur . ' мин' : '' ) ) );
			case 'frz':
				return array( 'Заморозка недели ' . $split[1], '1' === $value ? 'Заморожена' : $value );
		}
		$parts = array();
		if ( isset( $data['w'] ) ) {
			$parts[] = $data['w'] . ' кг';
		}
		if ( isset( $data['wa'] ) ) {
			$parts[] = 'талия ' . $data['wa'] . ' см';
		}
		return array( 'Замер тела', trim( ( $data['d'] ?? '' ) . ( $parts ? ' · ' . implode( ', ', $parts ) : '' ) ) );
	}
}
