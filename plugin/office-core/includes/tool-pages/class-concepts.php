<?php
/**
 * Страница «Промты и концепты»: каталог общих промптов, типажей психологов (с брифом и ссылкой на референсы),
 * вложенных концептов сайтов (Мини / Медиум) с настраиваемой воронкой статусов, датой продажи, дополнительными полями и статистикой.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Sanitizer;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Данные хранятся значениями страницы (tool_values), ключ => строка:
 *   cfg.title — название страницы (1–120);
 *   cfg.tab — название вкладки (1–30);
 *   cfg.icon — значок из Tools::ICONS (по умолчанию prompt);
 *   cfg.used — заметка «Уже использовано» (HTML из редактора, очищается через Sanitizer::clean);
 *   cfg.memo — заметка «Памятка» (HTML из редактора, очищается через Sanitizer::clean);
 *   cfg.statuses — JSON-массив статусов воронки [{id, n, c, r}];
 *   prm.<id> — общий промпт, JSON {n название, h? пояснение, t? текст, o порядок, cf? {fieldId: val}};
 *   fld.<id> — дополнительное поле, JSON {n название, s prm|arch|item, y тип, o порядок, k 0|1, f 0|1, v? [{i, n, c}]};
 *   arch.<id> — типаж психолога, JSON {n название, sub? подзаголовок, tags? [строки], ref? ссылка на референсы, brief? бриф, note? HTML-заметка, o порядок, cf? {fieldId: val}};
 *   item.<id> — концепт сайта, JSON {a id типажа, n название, k mini|medium, st id статуса, u? ссылка на сайте, d? дата ГГГГ-ММ-ДД, sd? дата продажи ГГГГ-ММ-ДД, note? HTML-заметка, o порядок, cf? {fieldId: val}}.
 */
class Concepts extends Tool_Page {

	public const VALUE_MAX    = 120000;
	public const PRM_MAX      = 100;
	public const FLD_MAX      = 40;
	public const ARCH_MAX     = 500;
	public const ITEM_MAX     = 2000;
	public const STATUSES_MAX = 20;
	public const OPT_MAX      = 40;
	public const TAGS_MAX     = 15;
	public const PROMPT_MAX   = 40000;
	public const NOTE_MAX     = 40000;
	public const TITLE_MAX    = 120;
	public const TAB_MAX      = 30;
	public const LINK_MAX     = 2000;

	public const FIELD_SCOPES  = array( 'prm', 'arch', 'item' );
	public const FIELD_TYPES   = array( 'text', 'long', 'link', 'date', 'number', 'check', 'select', 'tags' );
	public const STATUS_ROLES  = array( '', 'live', 'sold' );
	public const CONCEPT_KINDS = array( 'mini', 'medium' );
	public const ARCH_STATUSES = array( '', 'live', 'plan' );
	public const ARCH_GENDERS  = array( '', 'f', 'm' );
	public const PRM_STATUSES  = array( '', 'work', 'check', 'archive' );
	public const PRM_STAGES    = array( '', 'start', 'improve', 'publish' );
	public const PRM_KINDS     = array( 'mini', 'medium' );
	public const COLORS        = array( 'pj-1', 'pj-2', 'pj-3', 'pj-4', 'pj-5', 'pj-6', 'accent', 'amber', 'green', 'red', 'ink-3', 'rose', 'sky', 'olive' );

	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'concepts';
	}

	public function title(): string {
		return 'Промты и концепты';
	}

	public function note(): string {
		return 'Каталог промптов, типажей психологов и концептов сайтов (Мини / Медиум) со статусами, ссылками и статистикой';
	}

	public function icon(): string {
		return 'prompt';
	}

	public function import_max(): int {
		return Tools::PAGE_CHARS;
	}

	/**
	 * Ключ: [семейство, id]. null — не подходит.
	 *
	 * @param string $key Ключ.
	 * @return array{0:string,1:string}|null
	 */
	public static function split_key( string $key ): ?array {
		if ( 1 === preg_match( '/^cfg\.(title|tab|icon|used|memo|statuses)\z/D', $key, $m ) ) {
			return array( 'cfg', $m[1] );
		}
		if ( 1 === preg_match( '/^(prm|fld|arch|item)\.([a-z0-9][a-z0-9_-]{2,23})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2] );
		}
		return null;
	}

	public function valid_key( string $key ): bool {
		return null !== self::split_key( $key );
	}

	/**
	 * Разбор Markdown: строки «- ключ: значение».
	 *
	 * @param string $markdown Текст.
	 * @return array{values:array<string,string>,errors:list<string>,warnings:list<string>}
	 */
	public function parse( string $markdown ): array {
		$values   = array();
		$warnings = array();
		foreach ( preg_split( '/\R/u', $markdown ) as $n => $line ) {
			if ( preg_match( '/^\s*[-*–—]\s+([^:\s]+):[ \t]?(.*)$/u', $line, $m ) ) {
				$raw_key = trim( $m[1], '`*' );
				$raw_val = rtrim( $m[2] );
			} elseif ( preg_match( '/^\s*(?:`|\*\*)?((?:cfg|prm|fld|arch|item)\.[a-z0-9._-]+)(?:`|\*\*)?:[ \t]?(.*)$/u', $line, $m ) ) {
				$raw_key = $m[1];
				$raw_val = rtrim( $m[2] );
			} else {
				continue;
			}
			if ( isset( $values[ $raw_key ] ) ) {
				$warnings[] = sprintf( 'Строка %d: ключ «%s» повторяется, взято первое значение.', $n + 1, $raw_key );
				continue;
			}
			if ( strlen( $raw_val ) >= 2 && '`' === $raw_val[0] && '`' === $raw_val[ strlen( $raw_val ) - 1 ] ) {
				$inner = substr( $raw_val, 1, -1 );
				if ( str_starts_with( $inner, '{' ) || str_starts_with( $inner, '[' ) ) {
					$raw_val = $inner;
				}
			}
			$split   = self::split_key( $raw_key );
			$is_json = null !== $split && ( 'cfg' !== $split[0] || 'statuses' === $split[1] );
			$unesc   = (string) preg_replace_callback( '/\\\\(\\\\|n)/', static fn( $x ) => 'n' === $x[1] ? "\n" : '\\', $raw_val );
			if ( $is_json ) {
				$raw_ok   = null !== json_decode( $raw_val, true );
				$unesc_ok = $unesc !== $raw_val && null !== json_decode( $unesc, true );
				if ( $unesc_ok && ( ! $raw_ok || str_contains( $raw_val, '\\\\n' ) || str_contains( $raw_val, '\\\\"' ) ) ) {
					$values[ $raw_key ] = $unesc;
				} elseif ( $raw_ok ) {
					$values[ $raw_key ] = $raw_val;
				} else {
					$values[ $raw_key ] = $unesc;
				}
			} else {
				$values[ $raw_key ] = $unesc;
			}
		}
		return array(
			'values'   => $values,
			'errors'   => array(),
			'warnings' => $warnings,
		);
	}

	private static function line( $value, int $max ): string {
		return mb_substr( trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( is_string( $value ) ? $value : '' ) ) ), 0, $max );
	}

	private static function multiline( $value, int $max ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}
		return mb_substr( trim( Tools::plain( $value ) ), 0, $max );
	}

	private static function clean_rich_html( $raw, int $max ): string {
		if ( ! is_string( $raw ) ) {
			return '';
		}
		$html = trim( $raw );
		if ( '' === $html ) {
			return '';
		}
		$clean = Sanitizer::clean( $html );
		if ( Text::length( $clean ) > $max ) {
			$clean = mb_substr( $clean, 0, $max );
		}
		return $clean;
	}

	private static function int_in( $value, int $min, int $max ): ?int {
		if ( is_string( $value ) && 1 === preg_match( '/^-?(0|[1-9][0-9]{0,8})\z/D', trim( $value ) ) ) {
			$value = (int) trim( $value );
		}
		return is_int( $value ) && $value >= $min && $value <= $max ? $value : null;
	}

	private static function day_ok( $day ): bool {
		return is_string( $day )
			&& 1 === preg_match( '/^(\d{4})-(\d{2})-(\d{2})\z/D', $day, $m )
			&& checkdate( (int) $m[2], (int) $m[3], (int) $m[1] )
			&& $day >= '1900-01-01'
			&& $day <= '2100-12-31';
	}

	private static function id_ok( $id ): bool {
		return is_string( $id ) && 1 === preg_match( '/^[a-z0-9][a-z0-9_-]{1,23}\z/D', $id );
	}

	/**
	 * Очистка карты значений пользовательских полей (cf).
	 *
	 * @param mixed $raw Входное значение cf.
	 * @return array<string,mixed>
	 */
	private static function clean_cf( $raw ): array {
		if ( ! is_array( $raw ) || array_is_list( $raw ) ) {
			return array();
		}
		$out = array();
		$n   = 0;
		foreach ( $raw as $fid => $val ) {
			if ( ! self::id_ok( (string) $fid ) ) {
				continue;
			}
			++$n;
			if ( $n > self::FLD_MAX ) {
				break;
			}
			if ( is_bool( $val ) ) {
				if ( $val ) {
					$out[ (string) $fid ] = 1;
				}
			} elseif ( is_int( $val ) || is_float( $val ) ) {
				$out[ (string) $fid ] = (string) $val;
			} elseif ( is_string( $val ) ) {
				$clean = self::multiline( $val, 5000 );
				if ( '' !== $clean ) {
					$out[ (string) $fid ] = $clean;
				}
			} elseif ( is_array( $val ) && array_is_list( $val ) ) {
				$tags = array();
				foreach ( $val as $t ) {
					$ts = self::line( $t, 40 );
					if ( '' !== $ts && ! in_array( $ts, $tags, true ) ) {
						$tags[] = $ts;
						if ( count( $tags ) >= self::OPT_MAX ) {
							break;
						}
					}
				}
				if ( $tags ) {
					$out[ (string) $fid ] = $tags;
				}
			}
		}
		return $out;
	}

	/**
	 * Очистка значения поля.
	 *
	 * @param string $key   Ключ поля.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	public function clean_value( string $key, string $value ) {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return Db::bad( 'office_tool_key', sprintf( 'Неизвестный ключ «%s».', $key ) );
		}
		list( $fam, $id ) = $split;

		if ( 'cfg' === $fam ) {
			if ( 'title' === $id ) {
				$clean = self::line( $value, self::TITLE_MAX );
				return '' !== $clean ? $clean : Db::bad( 'office_tool_value', 'Название страницы не может быть пустым.' );
			}
			if ( 'tab' === $id ) {
				$clean = trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( $value ) ) );
				return '' !== $clean ? $clean : Db::bad( 'office_tool_value', 'Название вкладки не может быть пустым.' );
			}
			if ( 'icon' === $id ) {
				return $this->clean_icon( trim( $value ) );
			}
			if ( 'used' === $id || 'memo' === $id ) {
				return self::clean_rich_html( $value, self::NOTE_MAX );
			}
			if ( 'statuses' === $id ) {
				return $this->clean_statuses( $value );
			}
		}

		$in = json_decode( $value, true, 12 );
		if ( ! is_array( $in ) || array_is_list( $in ) ) {
			return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: ожидается JSON-объект.', $key ) );
		}

		if ( 'prm' === $fam ) {
			return $this->clean_prompt( $in );
		}
		if ( 'fld' === $fam ) {
			return $this->clean_field( $in );
		}
		if ( 'arch' === $fam ) {
			return $this->clean_archetype( $in );
		}
		if ( 'item' === $fam ) {
			return $this->clean_item( $in );
		}

		return Db::bad( 'office_tool_key', sprintf( 'Неизвестный ключ «%s».', $key ) );
	}

	/**
	 * Очистка списка статусов воронки (cfg.statuses).
	 *
	 * @param string $raw JSON-массив.
	 * @return string|\WP_Error
	 */
	private function clean_statuses( string $raw ) {
		$arr = json_decode( $raw, true, 8 );
		if ( ! is_array( $arr ) || ! array_is_list( $arr ) || count( $arr ) < 1 ) {
			return Db::bad( 'office_tool_value', 'Статусы воронки: нужен непустой список.' );
		}
		if ( count( $arr ) > self::STATUSES_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Статусов не может быть больше %d.', self::STATUSES_MAX ) );
		}
		$out  = array();
		$seen = array();
		foreach ( $arr as $row ) {
			if ( ! is_array( $row ) ) {
				continue;
			}
			$sid = isset( $row['id'] ) ? (string) $row['id'] : '';
			$n   = self::line( $row['n'] ?? '', 40 );
			if ( ! self::id_ok( $sid ) || '' === $n || isset( $seen[ $sid ] ) ) {
				continue;
			}
			$c            = isset( $row['c'] ) && is_string( $row['c'] ) && in_array( $row['c'], self::COLORS, true ) ? $row['c'] : 'ink-3';
			$r            = isset( $row['r'] ) && is_string( $row['r'] ) && in_array( $row['r'], self::STATUS_ROLES, true ) ? $row['r'] : '';
			$seen[ $sid ] = true;
			$item         = array(
				'id' => $sid,
				'n'  => $n,
				'c'  => $c,
			);
			if ( '' !== $r ) {
				$item['r'] = $r;
			}
			$out[] = $item;
		}
		if ( ! $out ) {
			return Db::bad( 'office_tool_value', 'Статусы воронки: не найдено ни одного корректного статуса.' );
		}
		return (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	}

	/**
	 * Очистка общего промпта (prm.<id>).
	 *
	 * @param array<string,mixed> $in Объект.
	 * @return string|\WP_Error
	 */
	private function clean_prompt( array $in ) {
		$n = self::line( $in['n'] ?? '', self::TITLE_MAX );
		if ( '' === $n ) {
			return Db::bad( 'office_tool_value', 'Промт: укажи название.' );
		}
		$h   = self::line( $in['h'] ?? '', 240 );
		$t   = self::multiline( $in['t'] ?? '', self::PROMPT_MAX );
		$o   = self::int_in( $in['o'] ?? 0, 0, 100000 ) ?? 0;
		$st  = isset( $in['st'] ) && is_string( $in['st'] ) && in_array( $in['st'], self::PRM_STATUSES, true ) ? $in['st'] : '';
		$et  = isset( $in['et'] ) && is_string( $in['et'] ) && in_array( $in['et'], self::PRM_STAGES, true ) ? $in['et'] : '';
		$k   = array();
		if ( isset( $in['k'] ) && is_array( $in['k'] ) ) {
			foreach ( $in['k'] as $kv ) {
				if ( is_string( $kv ) && in_array( $kv, self::PRM_KINDS, true ) && ! in_array( $kv, $k, true ) ) {
					$k[] = $kv;
				}
			}
		}
		$cf  = self::clean_cf( $in['cf'] ?? array() );
		$out = array(
			'n' => $n,
			'o' => $o,
		);
		if ( '' !== $h ) {
			$out['h'] = $h;
		}
		if ( '' !== $t ) {
			$out['t'] = $t;
		}
		if ( '' !== $st ) {
			$out['st'] = $st;
		}
		if ( '' !== $et ) {
			$out['et'] = $et;
		}
		if ( $k ) {
			$out['k'] = $k;
		}
		if ( $cf ) {
			$out['cf'] = $cf;
		}
		$json = (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return Text::length( $json ) <= self::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Промт слишком длинный.' );
	}

	/**
	 * Очистка дополнительного поля (fld.<id>).
	 *
	 * @param array<string,mixed> $in Объект.
	 * @return string|\WP_Error
	 */
	private function clean_field( array $in ) {
		$n = self::line( $in['n'] ?? '', 40 );
		if ( '' === $n ) {
			return Db::bad( 'office_tool_value', 'Дополнительное поле: укажи название.' );
		}
		$s = isset( $in['s'] ) && is_string( $in['s'] ) && in_array( $in['s'], self::FIELD_SCOPES, true ) ? $in['s'] : 'item';
		$y = isset( $in['y'] ) && is_string( $in['y'] ) && in_array( $in['y'], self::FIELD_TYPES, true ) ? $in['y'] : 'text';
		$o = self::int_in( $in['o'] ?? 0, 0, 100000 ) ?? 0;
		$k = ! empty( $in['k'] ) ? 1 : 0;
		$f = ! empty( $in['f'] ) && in_array( $y, array( 'select', 'tags', 'check' ), true ) ? 1 : 0;

		$out = array(
			'n' => $n,
			's' => $s,
			'y' => $y,
			'o' => $o,
			'k' => $k,
			'f' => $f,
		);

		if ( in_array( $y, array( 'select', 'tags' ), true ) ) {
			$opts = array();
			$seen = array();
			if ( isset( $in['v'] ) && is_array( $in['v'] ) ) {
				foreach ( $in['v'] as $opt ) {
					if ( ! is_array( $opt ) ) {
						continue;
					}
					$oid = isset( $opt['i'] ) ? (string) $opt['i'] : '';
					$on  = self::line( $opt['n'] ?? '', 40 );
					if ( ! self::id_ok( $oid ) || '' === $on || isset( $seen[ $oid ] ) ) {
						continue;
					}
					$oc           = isset( $opt['c'] ) && is_string( $opt['c'] ) && in_array( $opt['c'], self::COLORS, true ) ? $opt['c'] : 'ink-3';
					$seen[ $oid ] = true;
					$opts[]       = array(
						'i' => $oid,
						'n' => $on,
						'c' => $oc,
					);
					if ( count( $opts ) >= self::OPT_MAX ) {
						break;
					}
				}
			}
			$out['v'] = $opts;
		}

		$json = (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Поле: слишком много значений.' );
	}

	/**
	 * Очистка типажа психолога (arch.<id>).
	 *
	 * @param array<string,mixed> $in Объект.
	 * @return string|\WP_Error
	 */
	private function clean_archetype( array $in ) {
		$n = self::line( $in['n'] ?? '', self::TITLE_MAX );
		if ( '' === $n ) {
			return Db::bad( 'office_tool_value', 'Типаж: укажи название.' );
		}
		$st    = isset( $in['st'] ) && is_string( $in['st'] ) && in_array( $in['st'], self::ARCH_STATUSES, true ) ? $in['st'] : '';
		$g     = isset( $in['g'] ) && is_string( $in['g'] ) && in_array( $in['g'], self::ARCH_GENDERS, true ) ? $in['g'] : '';
		$sub   = self::line( $in['sub'] ?? '', 240 );
		$brief  = self::multiline( $in['brief'] ?? '', self::PROMPT_MAX );
		$medium = self::multiline( $in['medium'] ?? '', self::PROMPT_MAX );
		$note  = self::clean_rich_html( $in['note'] ?? '', self::NOTE_MAX );
		$o     = self::int_in( $in['o'] ?? 0, 0, 100000 ) ?? 0;

		$ref = trim( is_string( $in['ref'] ?? null ) ? $in['ref'] : '' );
		if ( '' !== $ref && null === Tools::safe_url( $ref ) ) {
			return Db::bad( 'office_tool_url', 'Ссылка на референсы: допустимы только ссылки https://, http:// или mailto:.' );
		}

		$tags = array();
		if ( isset( $in['tags'] ) && is_array( $in['tags'] ) ) {
			foreach ( $in['tags'] as $t ) {
				$ts = self::line( $t, 30 );
				if ( '' !== $ts && ! in_array( $ts, $tags, true ) ) {
					$tags[] = $ts;
					if ( count( $tags ) >= self::TAGS_MAX ) {
						break;
					}
				}
			}
		}

		$cf  = self::clean_cf( $in['cf'] ?? array() );
		$out = array(
			'n' => $n,
			'o' => $o,
		);
		if ( '' !== $st ) {
			$out['st'] = $st;
		}
		if ( '' !== $g ) {
			$out['g'] = $g;
		}
		if ( '' !== $sub ) {
			$out['sub'] = $sub;
		}
		if ( $tags ) {
			$out['tags'] = $tags;
		}
		if ( '' !== $ref ) {
			$out['ref'] = $ref;
		}
		if ( '' !== $brief ) {
			$out['brief'] = $brief;
		}
		if ( '' !== $medium ) {
			$out['medium'] = $medium;
		}
		if ( '' !== $note ) {
			$out['note'] = $note;
		}
		if ( $cf ) {
			$out['cf'] = $cf;
		}

		$json = (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return Text::length( $json ) <= self::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Типаж слишком длинный: сократи бриф или заметку.' );
	}

	/**
	 * Очистка концепта сайта (item.<id>).
	 *
	 * @param array<string,mixed> $in Объект.
	 * @return string|\WP_Error
	 */
	private function clean_item( array $in ) {
		$a = isset( $in['a'] ) ? (string) $in['a'] : '';
		if ( ! self::id_ok( $a ) ) {
			return Db::bad( 'office_tool_value', 'Концепт: не указан типаж.' );
		}
		$n = self::line( $in['n'] ?? '', self::TITLE_MAX );
		if ( '' === $n ) {
			return Db::bad( 'office_tool_value', 'Концепт: укажи название.' );
		}
		$k = isset( $in['k'] ) && is_string( $in['k'] ) && in_array( $in['k'], self::CONCEPT_KINDS, true ) ? $in['k'] : 'mini';

		$st = isset( $in['st'] ) ? (string) $in['st'] : 'idea';
		if ( ! self::id_ok( $st ) ) {
			$st = 'idea';
		}

		$u = trim( is_string( $in['u'] ?? null ) ? $in['u'] : '' );
		if ( '' !== $u && null === Tools::safe_url( $u ) ) {
			return Db::bad( 'office_tool_url', 'Ссылка на концепт: допустимы только ссылки https://, http:// или mailto:.' );
		}

		$d = isset( $in['d'] ) && is_string( $in['d'] ) ? trim( $in['d'] ) : '';
		if ( '' !== $d && ! self::day_ok( $d ) ) {
			return Db::bad( 'office_tool_value', 'Дата создания концепта: формат ГГГГ-ММ-ДД.' );
		}

		$sd = isset( $in['sd'] ) && is_string( $in['sd'] ) ? trim( $in['sd'] ) : '';
		if ( '' !== $sd && ! self::day_ok( $sd ) ) {
			return Db::bad( 'office_tool_value', 'Дата продажи концепта: формат ГГГГ-ММ-ДД.' );
		}

		$note = self::clean_rich_html( $in['note'] ?? '', self::NOTE_MAX );
		$o    = self::int_in( $in['o'] ?? 0, 0, 100000 ) ?? 0;
		$cf   = self::clean_cf( $in['cf'] ?? array() );

		$out = array(
			'a'  => $a,
			'n'  => $n,
			'k'  => $k,
			'st' => $st,
			'o'  => $o,
		);
		if ( '' !== $u ) {
			$out['u'] = $u;
		}
		if ( '' !== $d ) {
			$out['d'] = $d;
		}
		if ( '' !== $sd ) {
			$out['sd'] = $sd;
		}
		if ( '' !== $note ) {
			$out['note'] = $note;
		}
		if ( $cf ) {
			$out['cf'] = $cf;
		}

		$json = (string) wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
		return Text::length( $json ) <= self::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Концепт слишком длинный: сократи заметку.' );
	}

	/**
	 * Проверка лимитов количества записей по семействам.
	 *
	 * @param array<string,?string> $writes Что пишется.
	 * @param list<string>          $stored Уже сохранённые ключи.
	 */
	public function check_write( array $writes, array $stored ): ?\WP_Error {
		$final = array_fill_keys( $stored, true );
		foreach ( $writes as $k => $v ) {
			if ( null === $v ) {
				unset( $final[ $k ] );
			} else {
				$final[ $k ] = true;
			}
		}
		$counts = array(
			'prm'  => 0,
			'fld'  => 0,
			'arch' => 0,
			'item' => 0,
		);
		foreach ( array_keys( $final ) as $k ) {
			$sp = self::split_key( $k );
			if ( null !== $sp && isset( $counts[ $sp[0] ] ) ) {
				++$counts[ $sp[0] ];
			}
		}
		if ( $counts['prm'] > self::PRM_MAX ) {
			return Db::bad( 'office_tool_limit', sprintf( 'Общих промптов не может быть больше %d.', self::PRM_MAX ) );
		}
		if ( $counts['fld'] > self::FLD_MAX ) {
			return Db::bad( 'office_tool_limit', sprintf( 'Дополнительных полей не может быть больше %d.', self::FLD_MAX ) );
		}
		if ( $counts['arch'] > self::ARCH_MAX ) {
			return Db::bad( 'office_tool_limit', sprintf( 'Типажей не может быть больше %d.', self::ARCH_MAX ) );
		}
		if ( $counts['item'] > self::ITEM_MAX ) {
			return Db::bad( 'office_tool_limit', sprintf( 'Концептов не может быть больше %d.', self::ITEM_MAX ) );
		}
		return null;
	}

	/**
	 * Человекочитаемое описание поля для предпросмотра импорта.
	 *
	 * @param string $key   Ключ.
	 * @param string $value Значение.
	 * @return array{0:string,1:string}
	 */
	public function describe( string $key, string $value ): array {
		$sp = self::split_key( $key );
		if ( null === $sp ) {
			return array( $key, $value );
		}
		list( $fam, $id ) = $sp;
		if ( 'cfg' === $fam ) {
			$labels = array(
				'title'    => 'Название страницы',
				'tab'      => 'Название вкладки',
				'icon'     => 'Значок вкладки',
				'used'     => 'Уже использовано',
				'memo'     => 'Памятка',
				'statuses' => 'Статусы воронки',
			);
			return array( $labels[ $id ] ?? $key, mb_substr( $value, 0, 120 ) );
		}
		$obj  = json_decode( $value, true );
		$name = is_array( $obj ) && ! empty( $obj['n'] ) ? (string) $obj['n'] : $id;
		$pref = array(
			'prm'  => 'Общий промпт',
			'fld'  => 'Доп. поле',
			'arch' => 'Типаж',
			'item' => 'Концепт',
		);
		return array( ( $pref[ $fam ] ?? $fam ) . ': ' . $name, mb_substr( $value, 0, 120 ) );
	}
}
