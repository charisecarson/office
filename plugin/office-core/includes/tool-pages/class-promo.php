<?php
/**
 * Страница «Маркетинг»: личный трекер продвижения — задачи дня, контент и площадки, лиды, практика продаж, аналитика и итоги недели.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Sanitizer;
use Office\Core\Step_Links;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Данные хранятся значениями страницы (tool_values), ключ => строка:
 *   cfg.title — название страницы (1–120); cfg.tab — название вкладки (1–30); cfg.icon — значок из Tools::ICONS (по умолчанию chart);
 *   cfg.seed — «1», когда стартовые примеры площадок уже созданы;
 *   cfg.off — выходные дни недели (ISO 1–7 через запятую, например «6,7»; пусто — без выходных);
 *   cfg.pstart, cfg.pend — период больших целей, даты ГГГГ-ММ-ДД;
 *   cfg.g_emails — цель писем за период (0–10000, по умолчанию 30);
 *   cfg.g_practice — цель записей практики продаж за период (0–1000, по умолчанию 10);
 *   cfg.g_orders — цель заказов за период (0–1000, по умолчанию 1);
 *   cfg.h_posts — порог подсказки «публикаций на площадке без откликов» (1–100, по умолчанию 6);
 *   cfg.h_emails — порог подсказки «отправлено писем» (1–1000, по умолчанию 30);
 *   cfg.h_replies — порог подсказки «меньше ответов» (1–1000, по умолчанию 3);
 *   cfg.h_dialogs — порог подсказки «диалогов без оплат» (1–100, по умолчанию 1);
 *   pl.<id> — площадка, JSON {n название, u? ссылка, r? правила, gp цель постов/нед, lp? лимит постов/нед, gc цель комм/нед, lc? лимит комм/нед, c цвет 1–6, o порядок};
 *   post.<id> — публикация, JSON {p id площадки, t тема, f? формат, x? текст, s idea|draft|ready|pub, d? дата, u? ссылка, m1?: {v?, r?, c?, cl?, l?, d?}, m7?: {v?, r?, c?, cl?, l?, d?}};
 *   cmt.<id> — комментарий, JSON {p id площадки, d дата, u? ссылка, r 0|1 отклик, x? заметка};
 *   lead.<id> — лид, JSON {n имя, w? сайт, e? email, src? источник, au? ссылка на аудит, sk? ссылка на эскиз, ab? A|B, d? дата отправки, amt? сумма, st new|sent|replied|dialog|priced|paid|declined, x? заметка};
 *   pr.<id> — практика продаж, JSON {d дата, w что тренировала/с кем говорила, f? чего боялась, h? что произошло, imp? что улучшить};
 *   day.<ГГГГ-ММ-ДД> — день, JSON {a?: [ключи выполненных автозадач], t?: [{id, n текст, d 0|1}]};
 *   wk.<ГГГГ-Wнн> — итоги недели, JSON {w? что сработало, n? что нет, c? что меняю}.
 */
class Promo extends Tool_Page {

	public const PL_MAX   = 40;
	public const POST_MAX = 3000;
	public const CMT_MAX  = 4000;
	public const LEAD_MAX = 3000;
	public const PR_MAX   = 1000;
	public const DAY_MAX  = 1500;
	public const WK_MAX   = 300;

	public const POST_HTML_MAX  = 100000;
	public const POST_VALUE_MAX = 120000;
	public const COLORS        = 6;
	public const POST_STATUSES = array( 'idea', 'draft', 'ready', 'pub' );
	public const LEAD_STATUSES = array( 'new', 'sent', 'replied', 'dialog', 'priced', 'paid', 'declined' );
	public const AB_VARIANTS   = array( 'A', 'B' );

	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'promo';
	}

	public function title(): string {
		return 'Маркетинг';
	}

	public function note(): string {
		return 'Личный трекер продвижения: задачи дня, контент и площадки, лиды, практика продаж, аналитика и итоги недели';
	}

	public function icon(): string {
		return 'chart';
	}

	/**
	 * Ключ: [семейство, id]. null — не подходит.
	 *
	 * @param string $key Ключ.
	 * @return array{0:string,1:string}|null
	 */
	public static function split_key( string $key ): ?array {
		if ( 1 === preg_match( '/^cfg\.(title|tab|icon|seed|off|ab|pstart|pend|g_emails|g_practice|g_orders|h_posts|h_emails|h_replies|h_dialogs)\z/D', $key, $m ) ) {
			return array( 'cfg', $m[1] );
		}
		if ( 1 === preg_match( '/^(pl|post|cmt|lead|pr)\.([a-z0-9][a-z0-9_-]{2,23})\z/D', $key, $m ) ) {
			return array( $m[1], $m[2] );
		}
		if ( 1 === preg_match( '/^day\.(\d{4}-\d{2}-\d{2})\z/D', $key, $m ) && self::day_ok( $m[1] ) ) {
			return array( 'day', $m[1] );
		}
		if ( 1 === preg_match( '/^wk\.(\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))\z/D', $key, $m ) ) {
			return array( 'wk', $m[1] );
		}
		return null;
	}

	public function valid_key( string $key ): bool {
		return null !== self::split_key( $key );
	}

	/**
	 * Разбор Markdown для «Маркетинга»: поддерживает обычные строки «- ключ: значение»,
	 * маркеры «*»/«–»/«—», обратные кавычки или жирный шрифт вокруг ключа, строки без маркера
	 * и не ломает экранированные \n / \\ внутри готового JSON от ИИ.
	 *
	 * @param string $markdown Текст.
	 * @return array{values:array<string,string>,errors:list<string>,warnings:list<string>}
	 */
	public function parse( string $markdown ): array {
		$values   = array();
		$warnings = array();
		foreach ( preg_split( '/\R/u', $markdown ) as $n => $line ) {
			if ( preg_match( '/^\s*[-*–—]\s+([^:\s]+):[ \t]?(.*)$/u', $line, $m ) ) {
				$raw_key = trim( $m[1], "`*" );
				$raw_val = rtrim( $m[2] );
			} elseif ( preg_match( '/^\s*(?:`|\*\*)?((?:cfg|pl|post|cmt|lead|pr|day|wk)\.[a-z0-9._-]+)(?:`|\*\*)?:[ \t]?(.*)$/u', $line, $m ) ) {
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
			$is_json = null !== $split && ( 'cfg' !== $split[0] || 'ab' === $split[1] );
			$unesc   = (string) preg_replace_callback( '/\\\\(\\\\|n)/', static fn( $x ) => 'n' === $x[1] ? "\n" : '\\', $raw_val );
			if ( $is_json ) {
				$raw_ok   = null !== json_decode( $raw_val, true );
				$unesc_ok = $unesc !== $raw_val && null !== json_decode( $unesc, true );
				if ( $unesc_ok && ( ! $raw_ok || str_contains( $raw_val, '\\\\n' ) || str_contains( $raw_val, '\\\\"' ) ) ) {
					$values[ $raw_key ] = $unesc;
				} elseif ( $raw_ok ) {
					$values[ $raw_key ] = $raw_val;
				} else {
					$fixed = str_replace( array( '\<', '\>' ), array( '<', '>' ), $raw_val );
					$values[ $raw_key ] = $fixed !== $raw_val && null !== json_decode( $fixed, true ) ? $fixed : $unesc;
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
		$clean = trim( Tools::plain( $value ) );
		return mb_substr( $clean, 0, $max );
	}

	private static function clean_rich_html( string $raw ): string {
		$html = trim( $raw );
		if ( '' === $html ) {
			return '';
		}
		if ( preg_match( '/^```(?:html)?\s*\R([\s\S]*?)\R?```\s*\z/i', $html, $fm ) ) {
			$html = trim( $fm[1] );
		}
		$tag_ent  = '/&lt;\s*\/?\s*(?:p|br|h[1-6]|strong|b|em|i|s|del|mark|ul|ol|li|blockquote|hr|a|table|thead|tbody|tr|th|td|details|summary|div|span)\b[^&]*&gt;/i';
		$has_code = (bool) preg_match( '/<(?:code|pre)\b/i', $html );
		if ( ! $has_code ) {
			for ( $pass = 0; $pass < 2; $pass++ ) {
				if ( str_contains( $html, '&amp;lt;' ) ) {
					$html = str_replace( array( '&amp;lt;', '&amp;gt;', '&amp;quot;' ), array( '&lt;', '&gt;', '&quot;' ), $html );
				}
				if ( ! preg_match( $tag_ent, $html ) ) {
					break;
				}
				$has_rich_real = (bool) preg_match( '/<(?:h[1-6]|ul|ol|li|strong|b|em|i|blockquote|table|details|hr|a)\b/i', $html );
				if ( $has_rich_real ) {
					break;
				}
				$decoded = html_entity_decode( $html, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
				if ( preg_match( '/<(?:p|h[1-6]|ul|ol|li|blockquote|table|details|hr|div)\b/i', preg_replace( '~</?p\b[^>]*>|<br\s*/?>~i', '', $decoded ) ) ) {
					$unwrapped = (string) preg_replace( array( '~</p>\s*<p[^>]*>~i', '~^<p[^>]*>|</p>$~i', '~<br\s*/?>~i' ), array( "\n", '', "\n" ), $html );
					$html      = html_entity_decode( $unwrapped, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
				} else {
					$html = $decoded;
				}
			}
		}
		$norm = (string) preg_replace(
			array( '~<b\b[^>]*>~i', '~</b>~i', '~<i\b[^>]*>~i', '~</i>~i', '~<del\b[^>]*>~i', '~</del>~i', '~<h1\b[^>]*>~i', '~</h1>~i' ),
			array( '<strong>', '</strong>', '<em>', '</em>', '<s>', '</s>', '<h2>', '</h2>' ),
			$html
		);
		return Sanitizer::clean( $norm );
	}

	private static function day_ok( $day ): bool {
		return is_string( $day ) && 1 === preg_match( '/^(\d{4})-(\d{2})-(\d{2})\z/D', $day, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) && $day >= '2020-01-01' && $day <= '2100-12-31';
	}

	private static function int_in( $value, int $min, int $max ): ?int {
		if ( is_string( $value ) ) {
			$value = trim( $value );
			if ( 1 === preg_match( '/^(0|[1-9][0-9]{0,9})\z/D', $value ) ) {
				$value = (int) $value;
			}
		}
		return is_int( $value ) && $value >= $min && $value <= $max ? $value : null;
	}

	private static function num_in( $value, float $min, float $max, int $scale = 2 ): ?float {
		if ( is_string( $value ) ) {
			$value = str_replace( array( ' ', ',' ), array( '', '.' ), trim( $value ) );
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

	/**
	 * JSON-объект из значения.
	 *
	 * @param string $value JSON.
	 * @return array<string,mixed>|null
	 */
	private static function object( string $value ): ?array {
		$in = json_decode( $value, true, 10 );
		return is_array( $in ) && ! array_is_list( $in ) ? $in : null;
	}

	private static function encode( array $data ): string {
		return (string) wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	}

	private static function opt_url( $value, string $label ) {
		if ( null === $value || '' === $value ) {
			return '';
		}
		if ( ! is_string( $value ) ) {
			return Db::bad( 'office_tool_url', $label . ': ссылка должна быть строкой.' );
		}
		$u = trim( $value );
		if ( '' === $u ) {
			return '';
		}
		return null !== Tools::safe_url( $u ) ? $u : Db::bad( 'office_tool_url', $label . ': допустимы только ссылки https://, http:// и mailto:.' );
	}

	private static function clean_metrics( $in, string $label ) {
		if ( ! is_array( $in ) || array_is_list( $in ) ) {
			return Db::bad( 'office_tool_value', $label . ': неверный формат замера.' );
		}
		$out = array();
		foreach ( array( 'v', 'r', 'c', 'cl', 'l' ) as $k ) {
			if ( isset( $in[ $k ] ) && '' !== $in[ $k ] && null !== $in[ $k ] ) {
				$n = self::int_in( $in[ $k ], 0, 100000000 );
				if ( null === $n ) {
					return Db::bad( 'office_tool_value', $label . ': показатели должны быть целыми числами от 0.' );
				}
				$out[ $k ] = $n;
			}
		}
		if ( isset( $in['d'] ) && '' !== $in['d'] ) {
			if ( ! self::day_ok( $in['d'] ) ) {
				return Db::bad( 'office_tool_value', $label . ': дата замера в формате ГГГГ-ММ-ДД.' );
			}
			$out['d'] = $in['d'];
		}
		return $out;
	}

	public function clean_value( string $key, string $value ) {
		$split = self::split_key( $key );
		if ( null === $split ) {
			return Db::bad( 'office_tool_key', 'Ключ не подходит этой странице.' );
		}
		switch ( $split[0] ) {
			case 'cfg':
				return $this->clean_cfg( $split[1], $value );
			case 'pl':
				return $this->clean_pl( $value );
			case 'post':
				return $this->clean_post( $value );
			case 'cmt':
				return $this->clean_cmt( $value );
			case 'lead':
				return $this->clean_lead( $value );
			case 'pr':
				return $this->clean_pr( $value );
			case 'day':
				return $this->clean_day( $value );
			case 'wk':
				return $this->clean_wk( $value );
		}
		return Db::bad( 'office_tool_key', 'Ключ не подходит этой странице.' );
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
		if ( 'seed' === $field ) {
			return '1' === trim( $value ) ? '1' : Db::bad( 'office_tool_value', 'Служебное поле seed: допустимо только «1».' );
		}
		if ( 'off' === $field ) {
			$raw = trim( $value );
			if ( '' === $raw ) {
				return '';
			}
			$parts = array_filter( array_map( 'trim', explode( ',', $raw ) ), static fn( $x ) => '' !== $x );
			$days  = array();
			foreach ( $parts as $p ) {
				$n = self::int_in( $p, 1, 7 );
				if ( null === $n ) {
					return Db::bad( 'office_tool_value', 'Выходные дни: числа от 1 (пн) до 7 (вс) через запятую.' );
				}
				$days[ $n ] = $n;
			}
			ksort( $days );
			return implode( ',', $days );
		}
		if ( 'ab' === $field ) {
			$in = json_decode( $value, true );
			if ( ! is_array( $in ) || ! array_is_list( $in ) || count( $in ) < 1 || count( $in ) > 20 ) {
				return Db::bad( 'office_tool_value', 'Варианты писем: от 1 до 20 вариантов.' );
			}
			$out  = array();
			$seen = array();
			foreach ( $in as $item ) {
				if ( ! is_array( $item ) ) {
					return Db::bad( 'office_tool_value', 'Варианты писем: неверный формат.' );
				}
				$id   = trim( is_string( $item['id'] ?? null ) ? $item['id'] : '' );
				$name = self::line( $item['n'] ?? '', 61 );
				if ( 1 !== preg_match( '/^[A-Za-z0-9_-]{1,24}\z/D', $id ) || '' === $name || Text::length( $name ) > 60 ) {
					return Db::bad( 'office_tool_value', 'Варианты писем: нужен код (1–24 лат./цифры) и название (1–60 знаков).' );
				}
				if ( isset( $seen[ $id ] ) ) {
					continue;
				}
				$seen[ $id ] = true;
				$row         = array(
					'id' => $id,
					'n'  => $name,
				);
				if ( isset( $item['x'] ) && is_string( $item['x'] ) && '' !== trim( $item['x'] ) ) {
					$html = self::clean_rich_html( $item['x'] );
					if ( Text::length( $html ) > 50000 ) {
						return Db::bad( 'office_tool_value', 'Вариант письма: текст не длиннее 50 000 знаков.' );
					}
					if ( '' !== $html ) {
						$row['x'] = $html;
					}
				}
				if ( ! empty( $item['arch'] ) ) {
					$row['arch'] = 1;
				}
				if ( isset( $item['d'] ) && is_string( $item['d'] ) && '' !== trim( $item['d'] ) ) {
					if ( ! self::day_ok( trim( $item['d'] ) ) ) {
						return Db::bad( 'office_tool_value', 'Вариант письма: дата в формате ГГГГ-ММ-ДД.' );
					}
					$row['d'] = trim( $item['d'] );
				}
				$out[] = $row;
			}
			$json = self::encode( $out );
			return Text::length( $json ) <= 250000 ? $json : Db::bad( 'office_tool_value', 'Варианты писем: общий объём текстов слишком большой.' );
		}
		if ( 'pstart' === $field || 'pend' === $field ) {
			$d = trim( $value );
			if ( '' === $d ) {
				return '';
			}
			return self::day_ok( $d ) ? $d : Db::bad( 'office_tool_value', 'Дата периода целей: формат ГГГГ-ММ-ДД.' );
		}
		$ranges = array(
			'g_emails'   => array( 0, 10000, 'Цель по письмам: от 0 до 10 000.' ),
			'g_practice' => array( 0, 1000, 'Цель по практике продаж: от 0 до 1000.' ),
			'g_orders'   => array( 0, 1000, 'Цель по заказам: от 0 до 1000.' ),
			'h_posts'    => array( 1, 100, 'Порог публикаций без откликов: от 1 до 100.' ),
			'h_emails'   => array( 1, 1000, 'Порог отправленных писем: от 1 до 1000.' ),
			'h_replies'  => array( 1, 1000, 'Порог ответов: от 1 до 1000.' ),
			'h_dialogs'  => array( 1, 100, 'Порог диалогов без оплат: от 1 до 100.' ),
		);
		$r      = $ranges[ $field ];
		$n      = self::int_in( $value, $r[0], $r[1] );
		return null !== $n ? (string) $n : Db::bad( 'office_tool_value', $r[2] );
	}

	private function clean_pl( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Площадка: неверный формат.' );
		}
		$name  = self::line( $in['n'] ?? '', 81 );
		$color = self::int_in( $in['c'] ?? 1, 1, self::COLORS );
		$order = self::int_in( $in['o'] ?? 0, 0, 99999 );
		$gp    = self::int_in( $in['gp'] ?? 0, 0, 100 );
		$gc    = self::int_in( $in['gc'] ?? 0, 0, 500 );
		if ( '' === $name || Text::length( $name ) > 80 || null === $color || null === $order || null === $gp || null === $gc ) {
			return Db::bad( 'office_tool_value', 'Площадка: название 1–80 знаков, цвет 1–6, цели в неделю от 0.' );
		}
		$out = array(
			'n'  => $name,
			'gp' => $gp,
			'gc' => $gc,
			'c'  => $color,
			'o'  => $order,
		);
		if ( isset( $in['lp'] ) && '' !== $in['lp'] && null !== $in['lp'] ) {
			$lp = self::int_in( $in['lp'], 0, 200 );
			if ( null === $lp ) {
				return Db::bad( 'office_tool_value', 'Площадка: лимит публикаций в неделю от 0 до 200.' );
			}
			$out['lp'] = $lp;
		}
		if ( isset( $in['lc'] ) && '' !== $in['lc'] && null !== $in['lc'] ) {
			$lc = self::int_in( $in['lc'], 0, 1000 );
			if ( null === $lc ) {
				return Db::bad( 'office_tool_value', 'Площадка: лимит комментариев в неделю от 0 до 1000.' );
			}
			$out['lc'] = $lc;
		}
		$url = self::opt_url( $in['u'] ?? '', 'Ссылка площадки' );
		if ( is_wp_error( $url ) ) {
			return $url;
		}
		if ( '' !== $url ) {
			$out['u'] = $url;
		}
		if ( isset( $in['r'] ) && '' !== $in['r'] ) {
			$rules = self::multiline( $in['r'], 2001 );
			if ( Text::length( $rules ) > 2000 ) {
				return Db::bad( 'office_tool_value', 'Площадка: правила не длиннее 2000 знаков.' );
			}
			if ( '' !== $rules ) {
				$out['r'] = $rules;
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Площадка: слишком длинное описание.' );
	}

	private function clean_post( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Публикация: неверный формат.' );
		}
		$pid = $in['p'] ?? '';
		if ( is_string( $pid ) && str_starts_with( $pid, 'pl.' ) ) {
			$pid = substr( $pid, 3 );
		}
		if ( ! is_string( $pid ) || 1 !== preg_match( '/^[a-z0-9][a-z0-9_-]{2,23}\z/D', $pid ) ) {
			return Db::bad( 'office_tool_value', 'Публикация: укажи площадку.' );
		}
		$topic = self::line( $in['t'] ?? '', 201 );
		if ( '' === $topic || Text::length( $topic ) > 200 ) {
			return Db::bad( 'office_tool_value', 'Публикация: тема от 1 до 200 знаков.' );
		}
		$status = $in['s'] ?? 'idea';
		if ( ! is_string( $status ) || ! in_array( $status, self::POST_STATUSES, true ) ) {
			return Db::bad( 'office_tool_value', 'Публикация: статус — idea, draft, ready или pub.' );
		}
		$out = array(
			'p' => $pid,
			't' => $topic,
			's' => $status,
		);
		if ( isset( $in['f'] ) && '' !== $in['f'] ) {
			$fmt = self::line( $in['f'], 61 );
			if ( Text::length( $fmt ) > 60 ) {
				return Db::bad( 'office_tool_value', 'Публикация: формат не длиннее 60 знаков.' );
			}
			if ( '' !== $fmt ) {
				$out['f'] = $fmt;
			}
		}
		if ( isset( $in['d'] ) && '' !== $in['d'] ) {
			if ( ! self::day_ok( $in['d'] ) ) {
				return Db::bad( 'office_tool_value', 'Публикация: дата в формате ГГГГ-ММ-ДД.' );
			}
			$out['d'] = $in['d'];
		}
		$url = self::opt_url( $in['u'] ?? '', 'Ссылка публикации' );
		if ( is_wp_error( $url ) ) {
			return $url;
		}
		if ( '' !== $url ) {
			$out['u'] = $url;
		}
		if ( isset( $in['x'] ) && '' !== $in['x'] ) {
			if ( ! is_string( $in['x'] ) ) {
				return Db::bad( 'office_tool_value', 'Публикация: текст должен быть строкой.' );
			}
			$html = self::clean_rich_html( $in['x'] );
			if ( ! Sanitizer::is_blank( $html ) ) {
				if ( Text::length( $html ) > self::POST_HTML_MAX ) {
					return Db::bad( 'office_tool_value', sprintf( 'Публикация: текст после очистки не длиннее %d знаков.', self::POST_HTML_MAX ) );
				}
				$out['x'] = $html;
			}
		}
		foreach ( array( 'm1' => 'Замер D+1', 'm7' => 'Замер D+7' ) as $mk => $mlabel ) {
			if ( isset( $in[ $mk ] ) && null !== $in[ $mk ] && array() !== $in[ $mk ] ) {
				$m = self::clean_metrics( $in[ $mk ], $mlabel );
				if ( is_wp_error( $m ) ) {
					return $m;
				}
				if ( $m ) {
					$out[ $mk ] = $m;
				}
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= self::POST_VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Публикация слишком длинная: сократи текст.' );
	}

	private function clean_cmt( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Комментарий: неверный формат.' );
		}
		$pid = $in['p'] ?? '';
		if ( is_string( $pid ) && str_starts_with( $pid, 'pl.' ) ) {
			$pid = substr( $pid, 3 );
		}
		if ( ! is_string( $pid ) || 1 !== preg_match( '/^[a-z0-9][a-z0-9_-]{2,23}\z/D', $pid ) ) {
			return Db::bad( 'office_tool_value', 'Комментарий: укажи площадку.' );
		}
		$day = $in['d'] ?? '';
		if ( ! self::day_ok( $day ) ) {
			return Db::bad( 'office_tool_value', 'Комментарий: дата в формате ГГГГ-ММ-ДД.' );
		}
		$raw_r = $in['r'] ?? 0;
		$reply = self::int_in( is_bool( $raw_r ) ? (int) $raw_r : $raw_r, 0, 1 );
		if ( null === $reply ) {
			return Db::bad( 'office_tool_value', 'Комментарий: отклик — 0 или 1.' );
		}
		$out = array(
			'p' => $pid,
			'd' => $day,
			'r' => $reply,
		);
		$url = self::opt_url( $in['u'] ?? '', 'Ссылка комментария' );
		if ( is_wp_error( $url ) ) {
			return $url;
		}
		if ( '' !== $url ) {
			$out['u'] = $url;
		}
		if ( isset( $in['x'] ) && '' !== $in['x'] ) {
			$note = self::line( $in['x'], 301 );
			if ( Text::length( $note ) > 300 ) {
				return Db::bad( 'office_tool_value', 'Комментарий: заметка не длиннее 300 знаков.' );
			}
			if ( '' !== $note ) {
				$out['x'] = $note;
			}
		}
		return self::encode( $out );
	}

	private function clean_lead( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Лид: неверный формат.' );
		}
		$name = self::line( $in['n'] ?? '', 121 );
		if ( '' === $name || Text::length( $name ) > 120 ) {
			return Db::bad( 'office_tool_value', 'Лид: имя от 1 до 120 знаков.' );
		}
		$st = $in['st'] ?? 'new';
		if ( ! is_string( $st ) || ! in_array( $st, self::LEAD_STATUSES, true ) ) {
			return Db::bad( 'office_tool_value', 'Лид: неверный статус.' );
		}
		$out = array(
			'n'  => $name,
			'st' => $st,
		);
		foreach ( array( 'w' => 'Сайт лида', 'au' => 'Ссылка на аудит', 'sk' => 'Ссылка на эскиз' ) as $uk => $ulabel ) {
			$u = self::opt_url( $in[ $uk ] ?? '', $ulabel );
			if ( is_wp_error( $u ) ) {
				return $u;
			}
			if ( '' !== $u ) {
				$out[ $uk ] = $u;
			}
		}
		if ( isset( $in['e'] ) && '' !== $in['e'] ) {
			$email = self::line( $in['e'], 161 );
			if ( Text::length( $email ) > 160 ) {
				return Db::bad( 'office_tool_value', 'Лид: email не длиннее 160 знаков.' );
			}
			if ( '' !== $email ) {
				$out['e'] = $email;
			}
		}
		if ( isset( $in['src'] ) && '' !== $in['src'] ) {
			$src = self::line( $in['src'], 101 );
			if ( Text::length( $src ) > 100 ) {
				return Db::bad( 'office_tool_value', 'Лид: источник не длиннее 100 знаков.' );
			}
			if ( '' !== $src ) {
				$out['src'] = $src;
			}
		}
		if ( isset( $in['ab'] ) && '' !== $in['ab'] ) {
			$ab = trim( is_string( $in['ab'] ) ? $in['ab'] : '' );
			if ( 1 === strlen( $ab ) ) {
				$ab = strtoupper( $ab );
			}
			if ( 1 !== preg_match( '/^[A-Za-z0-9_-]{1,24}\z/D', $ab ) ) {
				return Db::bad( 'office_tool_value', 'Лид: неверный код варианта письма.' );
			}
			$out['ab'] = $ab;
		}
		if ( isset( $in['d'] ) && '' !== $in['d'] ) {
			if ( ! self::day_ok( $in['d'] ) ) {
				return Db::bad( 'office_tool_value', 'Лид: дата отправки в формате ГГГГ-ММ-ДД.' );
			}
			$out['d'] = $in['d'];
		}
		if ( isset( $in['amt'] ) && '' !== $in['amt'] && null !== $in['amt'] ) {
			$amt = self::num_in( $in['amt'], 0, 100000000, 2 );
			if ( null === $amt ) {
				return Db::bad( 'office_tool_value', 'Лид: сумма должна быть числом от 0.' );
			}
			$out['amt'] = $amt;
		}
		if ( isset( $in['x'] ) && '' !== $in['x'] ) {
			$note = self::multiline( $in['x'], 2001 );
			if ( Text::length( $note ) > 2000 ) {
				return Db::bad( 'office_tool_value', 'Лид: заметка не длиннее 2000 знаков.' );
			}
			if ( '' !== $note ) {
				$out['x'] = $note;
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Лид: запись слишком длинная.' );
	}

	private function clean_pr( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Практика продаж: неверный формат.' );
		}
		$day = $in['d'] ?? '';
		if ( ! self::day_ok( $day ) ) {
			return Db::bad( 'office_tool_value', 'Практика продаж: дата в формате ГГГГ-ММ-ДД.' );
		}
		$what = self::multiline( $in['w'] ?? '', 1501 );
		if ( '' === $what || Text::length( $what ) > 1500 ) {
			return Db::bad( 'office_tool_value', 'Практика продаж: укажи, что тренировала или с кем говорила (1–1500 знаков).' );
		}
		$out = array(
			'd' => $day,
			'w' => $what,
		);
		if ( ! isset( $in['imp'] ) && isset( $in['i'] ) && '' !== $in['i'] ) {
			$in['imp'] = $in['i'];
		}
		foreach ( array( 'f', 'h', 'imp' ) as $k ) {
			if ( isset( $in[ $k ] ) && '' !== $in[ $k ] ) {
				$txt = self::multiline( $in[ $k ], 1501 );
				if ( Text::length( $txt ) > 1500 ) {
					return Db::bad( 'office_tool_value', 'Практика продаж: поле не длиннее 1500 знаков.' );
				}
				if ( '' !== $txt ) {
					$out[ $k ] = $txt;
				}
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Практика продаж: запись слишком длинная.' );
	}

	private function clean_day( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Задачи дня: неверный формат.' );
		}
		$out = array();
		if ( isset( $in['a'] ) && array() !== $in['a'] ) {
			if ( ! is_array( $in['a'] ) || ! array_is_list( $in['a'] ) || count( $in['a'] ) > 50 ) {
				return Db::bad( 'office_tool_value', 'Задачи дня: не больше 50 отметок автозадач.' );
			}
			$auto = array();
			$seen = array();
			foreach ( $in['a'] as $ak ) {
				if ( ! is_string( $ak ) || 1 !== preg_match( '/^[a-z0-9:_-]{1,64}\z/D', $ak ) ) {
					return Db::bad( 'office_tool_value', 'Задачи дня: неверный ключ автозадачи.' );
				}
				if ( ! isset( $seen[ $ak ] ) ) {
					$seen[ $ak ] = true;
					$auto[]      = $ak;
				}
			}
			if ( $auto ) {
				$out['a'] = $auto;
			}
		}
		if ( isset( $in['t'] ) && array() !== $in['t'] ) {
			if ( ! is_array( $in['t'] ) || ! array_is_list( $in['t'] ) || count( $in['t'] ) > 50 ) {
				return Db::bad( 'office_tool_value', 'Задачи дня: не больше 50 своих задач в день.' );
			}
			$tasks = array();
			foreach ( $in['t'] as $idx => $t ) {
				if ( ! is_array( $t ) ) {
					return Db::bad( 'office_tool_value', 'Задачи дня: неверный формат задачи.' );
				}
				$tid   = isset( $t['id'] ) && '' !== trim( (string) $t['id'] ) ? trim( (string) $t['id'] ) : 't' . ( $idx + 1 );
				$name  = self::line( $t['n'] ?? '', 201 );
				$raw_d = $t['d'] ?? 0;
				$done  = self::int_in( is_bool( $raw_d ) ? (int) $raw_d : $raw_d, 0, 1 );
				$goal  = isset( $t['g'] ) ? self::int_in( $t['g'], 1, 100 ) : 1;
				if ( ! is_string( $tid ) || 1 !== preg_match( '/^[a-z0-9][a-z0-9_-]{1,23}\z/D', $tid ) || '' === $name || Text::length( $name ) > 200 || null === $done || null === $goal ) {
					return Db::bad( 'office_tool_value', 'Задачи дня: у задачи нужен id, текст (1–200 знаков), отметка 0|1 и цель 1–100.' );
				}
				$row = array(
					'id' => $tid,
					'n'  => $name,
					'd'  => $done,
				);
				if ( $goal > 1 ) {
					$cur = isset( $t['c'] ) ? self::int_in( $t['c'], 0, $goal ) : ( $done ? $goal : 0 );
					if ( null === $cur ) {
						return Db::bad( 'office_tool_value', 'Задачи дня: счётчик задачи должен быть от 0 до цели.' );
					}
					$row['g'] = $goal;
					$row['c'] = $cur;
					$row['d'] = $cur >= $goal ? 1 : 0;
				}
				$tasks[] = $row;
			}
			if ( $tasks ) {
				$out['t'] = $tasks;
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Задачи дня: запись слишком длинная.' );
	}

	private function clean_wk( string $value ) {
		$in = self::object( $value );
		if ( null === $in ) {
			return Db::bad( 'office_tool_value', 'Итоги недели: неверный формат.' );
		}
		$out = array();
		foreach ( array( 'w', 'n', 'c' ) as $k ) {
			if ( isset( $in[ $k ] ) && '' !== $in[ $k ] ) {
				$txt = self::multiline( $in[ $k ], 2501 );
				if ( Text::length( $txt ) > 2500 ) {
					return Db::bad( 'office_tool_value', 'Итоги недели: поле не длиннее 2500 знаков.' );
				}
				if ( '' !== $txt ) {
					$out[ $k ] = $txt;
				}
			}
		}
		$json = self::encode( $out );
		return Text::length( $json ) <= Tools::VALUE_MAX ? $json : Db::bad( 'office_tool_value', 'Итоги недели: запись слишком длинная.' );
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
			'pl'   => 0,
			'post' => 0,
			'cmt'  => 0,
			'lead' => 0,
			'pr'   => 0,
			'day'  => 0,
			'wk'   => 0,
		);
		foreach ( array_keys( $final ) as $key ) {
			$split = self::split_key( (string) $key );
			if ( $split && isset( $counts[ $split[0] ] ) ) {
				++$counts[ $split[0] ];
			}
		}
		$limits = array(
			'pl'   => array( self::PL_MAX, 'Площадок не больше %d.' ),
			'post' => array( self::POST_MAX, 'Публикаций не больше %d.' ),
			'cmt'  => array( self::CMT_MAX, 'Комментариев не больше %d.' ),
			'lead' => array( self::LEAD_MAX, 'Лидов не больше %d.' ),
			'pr'   => array( self::PR_MAX, 'Записей практики продаж не больше %d.' ),
			'day'  => array( self::DAY_MAX, 'Дней с задачами не больше %d.' ),
			'wk'   => array( self::WK_MAX, 'Итогов недель не больше %d.' ),
		);
		foreach ( $limits as $family => $limit ) {
			if ( $counts[ $family ] > $limit[0] ) {
				return Db::bad( 'office_tool_full', sprintf( $limit[1], $limit[0] ) );
			}
		}
		return null;
	}

	public function after_write( array $inst, array $changes ): void {
		Step_Links::sync_promo( $inst + array( 'key' => $this->key() ), $changes );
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
					'title'      => 'Название страницы',
					'tab'        => 'Название вкладки',
					'icon'       => 'Значок вкладки',
					'seed'       => 'Стартовые площадки созданы',
					'off'        => 'Выходные дни недели',
					'pstart'     => 'Начало периода целей',
					'pend'       => 'Конец периода целей',
					'g_emails'   => 'Цель периода: письма',
					'g_practice' => 'Цель периода: практика продаж',
					'g_orders'   => 'Цель периода: заказы',
					'h_posts'    => 'Подсказка: постов без откликов',
					'h_emails'   => 'Подсказка: писем отправлено',
					'h_replies'  => 'Подсказка: минимум ответов',
					'h_dialogs'  => 'Подсказка: диалогов без оплат',
				);
				return array( $labels[ $split[1] ] ?? $key, $value );
			case 'pl':
				return array( 'Площадка', (string) ( $data['n'] ?? '' ) );
			case 'post':
				return array( 'Публикация', trim( ( $data['d'] ?? '' ) . ' · ' . ( $data['t'] ?? '' ) ) );
			case 'cmt':
				return array( 'Комментарий', trim( ( $data['d'] ?? '' ) . ( ! empty( $data['r'] ) ? ' · с откликом' : '' ) ) );
			case 'lead':
				return array( 'Лид', trim( ( $data['n'] ?? '' ) . ( ! empty( $data['e'] ) ? ' · ' . $data['e'] : '' ) ) );
			case 'pr':
				return array( 'Практика продаж', trim( ( $data['d'] ?? '' ) . ' · ' . mb_substr( (string) ( $data['w'] ?? '' ), 0, 80 ) ) );
			case 'day':
				$cnt = is_array( $data['t'] ?? null ) ? count( $data['t'] ) : 0;
				return array( 'Задачи дня ' . $split[1], $cnt ? 'Своих задач: ' . $cnt : 'Отметки дня' );
			case 'wk':
				return array( 'Итоги недели ' . $split[1], mb_substr( (string) ( $data['w'] ?? $data['c'] ?? 'Заполнено' ), 0, 80 ) );
		}
		return array( $key, $value );
	}
}
