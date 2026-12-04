<?php
/**
 * Страница «Стена»: выгрузка в Markdown и разбор файла для импорта.
 *
 * @package Office\Core
 */

namespace Office\Core;

use Office\Core\Tool_Pages\Wall_Page as P;

defined( 'ABSPATH' ) || exit;

/**
 * Формат «Стена 1» (читается человеком и разбирается обратно без потерь):
 *
 *   # Название: проект
 *   - Формат: Стена 1
 *   - Страница / Вкладка / Значок / Группировка: настройки (только заданные)
 *   ## Поле: Название          — номер, порядок, вид, «Фильтр слева», «На свёрнутой карточке», строки «Значение: название | цвет | номер»
 *   ## Карточка: Название       — строка «> номер … · порядок … · избранная · закреплена · создана … · изменена …», затем «- Поле: значение»;
 *                                 длинный текст — строка «- Поле:» и блок с отступом в четыре пробела (Markdown, см. Wall_Text);
 *                                 «Выбор» — название значения, «Теги» — названия через запятую (запятая в названии — «\,»),
 *                                 «Галочка» — «да», число и дата — как есть; обратная черта в однострочном значении — «\\».
 * Карточки ссылаются на поля и значения по названию, поэтому файл можно править и писать руками; номера нужны, чтобы повторный импорт
 * узнавал то же поле или ту же карточку (без номера он выводится из названия и импорт остаётся повторяемым). Разбор — один проход по
 * строкам; регулярных выражений над строками пользователя нет. Всё, что принято, ещё раз очищает Wall_Page::clean_value при записи.
 */
final class Wall_Markdown {

	public const FORMAT    = 'Стена 1';
	public const MAX_LINES = 70000;
	public const MAX_LINE  = 40000;
	public const MAX_BLOCK = 20000;
	public const WARNINGS  = 40;

	/**
	 * Виды полей словами.
	 */
	public const KINDS = array(
		'text'   => 'Короткий текст',
		'long'   => 'Длинный текст',
		'prompt' => 'Промт',
		'select' => 'Выбор',
		'tags'   => 'Теги',
		'link'   => 'Ссылка',
		'date'   => 'Дата',
		'number' => 'Число',
		'check'  => 'Галочка',
	);

	/**
	 * Строка файла: подпись → ключ настройки.
	 */
	private const SETTINGS = array(
		'Страница' => 'title',
		'Вкладка'  => 'tab',
		'Значок'   => 'icon',
	);

	/**
	 * Выгрузка.
	 *
	 * @param array<string,string> $values  Значения страницы (или часть: при копии перед заменой).
	 * @param string               $heading Заголовок файла.
	 * @return string
	 */
	public static function export( array $values, string $heading ): string {
		$fields = array();
		$cards  = array();
		foreach ( $values as $key => $value ) {
			$split = P::split_key( (string) $key );
			if ( ! $split || ! in_array( $split[0], array( 'field', 'card' ), true ) ) {
				continue;
			}
			$obj = P::object( (string) $value );
			if ( $obj ) {
				if ( 'field' === $split[0] ) {
					$fields[ $split[1] ] = $obj;
				} else {
					$cards[ $split[1] ] = $obj;
				}
			}
		}
		$by_order = static fn( array $list ) => static function ( $a, $b ) use ( $list ): int {
			return ( (int) $list[ $a ]['o'] <=> (int) $list[ $b ]['o'] ) ?: strcmp( (string) $a, (string) $b );
		};
		uksort( $fields, $by_order( $fields ) );
		uksort( $cards, $by_order( $cards ) );

		$out   = array( '# ' . self::one( $heading ), '', '- Формат: ' . self::FORMAT );
		$names = array_flip( self::SETTINGS );
		foreach ( $names as $key => $label ) {
			if ( isset( $values[ 'cfg.' . $key ] ) ) {
				$out[] = '- ' . $label . ': ' . self::esc( (string) $values[ 'cfg.' . $key ] );
			}
		}
		$group = $values['cfg.group'] ?? null;
		if ( null !== $group && isset( $fields[ $group ] ) ) {
			$out[] = '- Группировка: ' . self::esc( (string) $fields[ $group ]['n'] );
		}
		foreach ( $fields as $id => $f ) {
			$out[] = '';
			array_push( $out, ...self::field_lines( (string) $id, $f ) );
		}
		foreach ( $cards as $id => $c ) {
			$out[] = '';
			array_push( $out, ...self::card_lines( (string) $id, $c, $fields ) );
		}
		return implode( "\n", $out ) . "\n";
	}

	/**
	 * Раздел поля.
	 *
	 * @param string              $id Номер.
	 * @param array<string,mixed> $f  Поле.
	 * @return list<string>
	 */
	private static function field_lines( string $id, array $f ): array {
		$type = (string) $f['y'];
		$out  = array(
			'## Поле: ' . self::esc( (string) $f['n'] ),
			'- Номер: ' . $id,
			'- Порядок: ' . (int) $f['o'],
			'- Вид: ' . ( self::KINDS[ $type ] ?? $type ),
		);
		if ( ! empty( $f['f'] ) ) {
			$out[] = '- Фильтр слева: да';
		}
		if ( ! empty( $f['k'] ) ) {
			$out[] = '- На свёрнутой карточке: да';
		}
		foreach ( (array) ( $f['v'] ?? array() ) as $o ) {
			$out[] = '- Значение: ' . self::one( (string) $o['n'] ) . ' | ' . ( P::COLOR_NAMES[ $o['c'] ] ?? 'Серый' ) . ' | ' . $o['i'];
		}
		return $out;
	}

	/**
	 * Раздел карточки.
	 *
	 * @param string                            $id     Номер.
	 * @param array<string,mixed>               $c      Карточка.
	 * @param array<string,array<string,mixed>> $fields Поля (порядок показа).
	 * @return list<string>
	 */
	private static function card_lines( string $id, array $c, array $fields ): array {
		$meta = array( 'номер ' . $id, 'порядок ' . (int) $c['o'] );
		if ( ! empty( $c['f'] ) ) {
			$meta[] = 'избранная';
		}
		if ( ! empty( $c['p'] ) ) {
			$meta[] = 'закреплена';
		}
		$meta[] = 'создана ' . $c['c'];
		$meta[] = 'изменена ' . $c['m'];
		$out    = array( '## Карточка: ' . self::esc( (string) $c['t'] ), '> ' . implode( ' · ', $meta ), '' );
		foreach ( $fields as $fid => $f ) {
			$fid  = (string) $fid;
			$type = (string) $f['y'];
			$kind = P::TYPES[ $type ] ?? '';
			if ( ! isset( $c[ $kind ][ $fid ] ) ) {
				continue;
			}
			$val   = $c[ $kind ][ $fid ];
			$label = '- ' . $f['n'] . ':';
			$names = array();
			foreach ( (array) ( $f['v'] ?? array() ) as $o ) {
				$names[ (string) $o['i'] ] = (string) $o['n'];
			}
			switch ( $type ) {
				case 'long':
					$md = Wall_Text::to_markdown( (string) $val );
					if ( '' === trim( $md ) ) {
						break;
					}
					$out[] = $label;
					foreach ( explode( "\n", $md ) as $line ) {
						$out[] = '' === $line ? '' : '    ' . $line;
					}
					break;
				case 'prompt':
					$pt = str_replace( array( "\r\n", "\r" ), "\n", (string) $val );
					if ( '' === trim( $pt ) ) {
						break;
					}
					$out[] = $label;
					foreach ( explode( "\n", $pt ) as $line ) {
						$out[] = '' === $line ? '' : '    ' . $line;
					}
					break;
				case 'select':
					if ( isset( $names[ $val ] ) ) {
						$out[] = $label . ' ' . self::esc( $names[ $val ] );
					}
					break;
				case 'tags':
					$list = array();
					foreach ( (array) $val as $tid ) {
						if ( isset( $names[ $tid ] ) ) {
							$list[] = strtr(
								$names[ $tid ],
								array(
									'\\' => '\\\\',
									','  => '\\,',
								)
							);
						}
					}
					if ( $list ) {
						$out[] = $label . ' ' . implode( ', ', $list );
					}
					break;
				case 'check':
					$out[] = $label . ' да';
					break;
				case 'number':
					$out[] = $label . ' ' . $val;
					break;
				default:
					$out[] = $label . ' ' . self::esc( (string) $val );
			}
		}
		return $out;
	}

	/**
	 * Одна строка (в заголовке файла).
	 *
	 * @param string $text Текст.
	 */
	private static function one( string $text ): string {
		return trim( str_replace( array( "\r", "\n" ), ' ', $text ) );
	}

	/**
	 * Обратная черта в однострочном значении удваивается.
	 *
	 * @param string $text Текст.
	 */
	private static function esc( string $text ): string {
		return strtr( self::one( $text ), array( '\\' => '\\\\' ) );
	}

	/**
	 * Обратное к esc.
	 *
	 * @param string $text Текст.
	 */
	private static function unesc( string $text ): string {
		return false === strpos( $text, '\\' ) ? $text : strtr( $text, array( '\\\\' => '\\' ) );
	}

	/**
	 * Теги через запятую; «\,» — запятая в названии, «\\» — обратная черта.
	 *
	 * @param string $text Строка.
	 * @return list<string>
	 */
	private static function split_tags( string $text ): array {
		$out = array();
		$buf = '';
		$n   = strlen( $text );
		for ( $i = 0; $i < $n; $i++ ) {
			$c = $text[ $i ];
			if ( '\\' === $c && $i + 1 < $n && ( ',' === $text[ $i + 1 ] || '\\' === $text[ $i + 1 ] ) ) {
				$buf .= $text[ $i + 1 ];
				++$i;
			} elseif ( ',' === $c ) {
				$out[] = trim( $buf );
				$buf   = '';
			} else {
				$buf .= $c;
			}
		}
		$out[] = trim( $buf );
		return array_values( array_filter( $out, static fn( $t ) => '' !== $t ) );
	}

	/**
	 * Строка «ключ: значение» → [ключ, значение].
	 *
	 * @param string $text Текст после «- ».
	 * @return array{0:string,1:string}
	 */
	private static function pair( string $text ): array {
		$at = strpos( $text, ':' );
		if ( false === $at ) {
			return array( trim( $text ), '' );
		}
		return array( trim( substr( $text, 0, $at ) ), trim( substr( $text, $at + 1 ) ) );
	}

	/**
	 * Да или нет словами; null — не понял.
	 *
	 * @param string $text Текст.
	 */
	private static function yes( string $text ): ?bool {
		$t = mb_strtolower( trim( $text ) );
		if ( in_array( $t, array( 'да', 'yes', 'true', '1', '+' ), true ) ) {
			return true;
		}
		return in_array( $t, array( 'нет', 'no', 'false', '0', '-', '' ), true ) ? false : null;
	}

	/**
	 * Номер из текста: свой, если он подходит, иначе выводится из названия (повторный импорт даёт тот же номер).
	 *
	 * @param string $given Номер из файла.
	 * @param string $seed  Основа.
	 * @param string $lead  Первая буква.
	 */
	private static function ident( string $given, string $seed, string $lead ): string {
		return '' !== $given ? $given : $lead . substr( md5( $seed ), 0, 9 );
	}

	/**
	 * Разбор файла.
	 *
	 * @param string $md Текст.
	 * @return array{values:array<string,string>,errors:list<string>,warnings:list<string>}
	 */
	public static function parse( string $md ): array {
		$errors   = array();
		$warnings = array();
		$warn     = static function ( string $text ) use ( &$warnings ): void {
			if ( count( $warnings ) < self::WARNINGS ) {
				$warnings[] = $text;
			}
		};
		$lines = explode( "\n", str_replace( "\r", '', $md ) );
		$total = count( $lines );
		if ( $total > self::MAX_LINES ) {
			return array(
				'values'   => array(),
				'errors'   => array( sprintf( 'В файле больше %s строк: раздели его на части.', number_format( self::MAX_LINES, 0, '', ' ' ) ) ),
				'warnings' => array(),
			);
		}

		$head    = array();
		$fields  = array();
		$cards   = array();
		$section = 'head';
		$cur     = -1;
		$format  = false;
		for ( $i = 0; $i < $total; $i++ ) {
			$line = $lines[ $i ];
			$no   = $i + 1;
			if ( strlen( $line ) > self::MAX_LINE ) {
				$errors[] = sprintf( 'Строка %d слишком длинная: не больше %d знаков.', $no, self::MAX_LINE );
				continue;
			}
			if ( '' === trim( $line ) || str_starts_with( $line, '# ' ) ) {
				continue;
			}
			if ( str_starts_with( $line, '## ' ) ) {
				$rest = trim( substr( $line, 3 ) );
				if ( str_starts_with( $rest, 'Поле:' ) ) {
					$section  = 'field';
					$fields[] = array(
						'name' => self::unesc( trim( substr( $rest, strlen( 'Поле:' ) ) ) ),
						'line' => $no,
						'opts' => array(),
					);
					$cur      = count( $fields ) - 1;
				} elseif ( str_starts_with( $rest, 'Карточка:' ) ) {
					$section = 'card';
					$cards[] = array(
						'title' => self::unesc( trim( substr( $rest, strlen( 'Карточка:' ) ) ) ),
						'line'  => $no,
						'meta'  => array(),
						'items' => array(),
					);
					$cur     = count( $cards ) - 1;
				} else {
					$section = 'skip';
					$warn( sprintf( 'Строка %d: раздел «%s» не известен, пропущен.', $no, Text::line( mb_substr( $rest, 0, 40 ) ) ) );
				}
				continue;
			}
			if ( '>' === $line[0] ) {
				if ( 'card' === $section ) {
					foreach ( explode( ' · ', trim( substr( $line, 1 ) ) ) as $token ) {
						$cards[ $cur ]['meta'][] = trim( $token );
					}
				}
				continue;
			}
			if ( ! str_starts_with( $line, '- ' ) ) {
				$warn( sprintf( 'Строка %d: не понятна, пропущена.', $no ) );
				continue;
			}
			$text = substr( $line, 2 );
			if ( 'head' === $section ) {
				list( $k, $v ) = self::pair( $text );
				$head[ $k ]    = $v;
				if ( 'Формат' === $k ) {
					$format = true;
				}
			} elseif ( 'field' === $section ) {
				list( $k, $v ) = self::pair( $text );
				if ( 'Значение' === $k ) {
					$fields[ $cur ]['opts'][] = array( $v, $no );
				} elseif ( ! isset( $fields[ $cur ]['attr'][ $k ] ) ) {
					$fields[ $cur ]['attr'][ $k ] = $v;
				}
			} elseif ( 'card' === $section ) {
				$block = null;
				if ( ':' === substr( rtrim( $text ), -1 ) ) {
					$block = array();
					for ( $j = $i + 1; $j < $total; $j++ ) {
						$next = $lines[ $j ];
						if ( '' !== trim( $next ) && ! str_starts_with( $next, '    ' ) ) {
							break;
						}
						$block[] = '' === trim( $next ) ? '' : substr( $next, 4 );
					}
					$i = $j - 1;
					while ( $block && '' === end( $block ) ) {
						array_pop( $block );
					}
					$block = $block ? implode( "\n", $block ) : null;
				}
				$cards[ $cur ]['items'][] = array( $text, $block, $no );
			}
		}
		if ( ! $format && ( $fields || $cards ) ) {
			$warn( 'В файле нет строки «- Формат: ' . self::FORMAT . '»: читаю по правилам этого формата.' );
		}

		$values = array();
		$byname = array();
		$byid   = array();
		$out    = self::read_fields( $fields, $errors, $warn );
		foreach ( $out['fields'] as $f ) {
			$values[ 'field.' . $f['id'] ] = P::encode( $f['json'] );
			$byname[ $f['name'] ]          = $f;
			$byid[ $f['id'] ]              = $f;
		}
		foreach ( array(
			'Страница' => 'title',
			'Вкладка'  => 'tab',
			'Значок'   => 'icon',
		) as $label => $key ) {
			if ( isset( $head[ $label ] ) && '' !== $head[ $label ] ) {
				$values[ 'cfg.' . $key ] = self::unesc( $head[ $label ] );
			}
		}
		if ( isset( $head['Группировка'] ) && '' !== $head['Группировка'] ) {
			$name = self::unesc( $head['Группировка'] );
			if ( isset( $byname[ $name ] ) ) {
				$values['cfg.group'] = $byname[ $name ]['id'];
			} else {
				$warn( sprintf( 'Группировка: поля «%s» в файле нет, пропущено.', Text::line( mb_substr( $name, 0, 40 ) ) ) );
			}
		}
		if ( count( $cards ) > P::CARDS_MAX ) {
			$errors[] = sprintf( 'В файле %d карточек, на странице не больше %d.', count( $cards ), P::CARDS_MAX );
			$cards    = array_slice( $cards, 0, P::CARDS_MAX );
		}
		if ( $cards && ! $byname ) {
			$warn( 'В файле нет разделов «## Поле: …»: значения карточек не распознаны. Выгрузи страницу и правь выгрузку.' );
		}
		self::read_cards( $cards, $byname, $values, $errors, $warn );
		return array(
			'values'   => $values,
			'errors'   => $errors,
			'warnings' => $warnings,
		);
	}

	/**
	 * Поля из разобранных разделов.
	 *
	 * @param list<array<string,mixed>> $raw    Разделы полей.
	 * @param list<string>              $errors Ошибки.
	 * @param callable                  $warn   Предупреждение.
	 * @return array{fields:list<array<string,mixed>>}
	 */
	private static function read_fields( array $raw, array &$errors, callable $warn ): array {
		$kinds = array();
		foreach ( self::KINDS as $type => $label ) {
			$kinds[ mb_strtolower( $label ) ] = $type;
		}
		$kinds['промпт'] = 'prompt';
		$colors = array();
		foreach ( P::COLOR_NAMES as $token => $label ) {
			$colors[ mb_strtolower( $label ) ] = $token;
			$colors[ $token ]                  = $token;
		}
		if ( count( $raw ) > P::FIELDS_MAX ) {
			$errors[] = sprintf( 'В файле %d полей, на странице не больше %d.', count( $raw ), P::FIELDS_MAX );
			$raw      = array_slice( $raw, 0, P::FIELDS_MAX );
		}
		$out   = array();
		$ids   = array();
		$names = array();
		foreach ( $raw as $idx => $r ) {
			$name = P::line( $r['name'], P::FIELD_NAME + 1 );
			$at   = sprintf( 'Строка %d', $r['line'] );
			$attr = $r['attr'] ?? array();
			if ( '' === $name || Text::length( $name ) > P::FIELD_NAME ) {
				$errors[] = sprintf( '%s: название поля от 1 до %d знаков.', $at, P::FIELD_NAME );
				continue;
			}
			if ( isset( $names[ mb_strtolower( $name ) ] ) ) {
				$errors[] = sprintf( '%s: поле «%s» повторяется, назови поля по-разному.', $at, $name );
				continue;
			}
			$names[ mb_strtolower( $name ) ] = true;
			$given                           = $attr['Номер'] ?? '';
			if ( '' !== $given && ! P::id_ok( $given ) ) {
				$errors[] = sprintf( '%s: номер поля «%s» — от 4 до 16 латинских букв в нижнем регистре и цифр.', $at, $name );
				continue;
			}
			$id = self::ident( $given, 'field|' . mb_strtolower( $name ), 'f' );
			if ( isset( $ids[ $id ] ) ) {
				$errors[] = sprintf( '%s: номер поля «%s» уже у другого поля.', $at, $name );
				continue;
			}
			$ids[ $id ] = true;
			$kind       = mb_strtolower( $attr['Вид'] ?? '' );
			if ( '' === $kind ) {
				$type = 'text';
			} elseif ( isset( $kinds[ $kind ] ) ) {
				$type = $kinds[ $kind ];
			} else {
				$errors[] = sprintf( '%s: у поля «%s» вид «%s» не известен. Виды: %s.', $at, $name, Text::line( mb_substr( (string) ( $attr['Вид'] ?? '' ), 0, 30 ) ), implode( ', ', self::KINDS ) );
				continue;
			}
			$order = P::int_in( $attr['Порядок'] ?? (string) $idx, 0, 99999 );
			$flag  = self::yes( $attr['Фильтр слева'] ?? '' );
			$card  = self::yes( $attr['На свёрнутой карточке'] ?? '' );
			if ( null === $flag || null === $card ) {
				$warn( sprintf( '%s: у поля «%s» признак — «да» или «нет»; принято «нет».', $at, $name ) );
			}
			$list = in_array( $type, P::SELECT_TYPES, true );
			if ( $flag && ! in_array( $type, P::FILTER_TYPES, true ) ) {
				$warn( sprintf( '%s: фильтром может быть только поле «Выбор», «Теги», «Число» или «Галочка»; у поля «%s» фильтр не включён.', $at, $name ) );
				$flag = false;
			}
			$json = array(
				'n' => $name,
				'y' => $type,
				'o' => $order ?? $idx,
				'f' => $flag ? 1 : 0,
				'k' => $card ? 1 : 0,
			);
			$opts = array();
			if ( $list ) {
				$taken = array();
				foreach ( $r['opts'] as $opt ) {
					$one = self::read_option( $opt[0], $id, $colors );
					if ( isset( $taken[ $one['i'] ] ) ) {
						$errors[] = sprintf( 'Строка %d: номер значения «%s» повторяется.', $opt[1], $one['n'] );
						continue;
					}
					$taken[ $one['i'] ] = true;
					$opts[]             = $one;
				}
				if ( count( $opts ) > P::OPTIONS_MAX ) {
					$errors[] = sprintf( '%s: у поля «%s» значений больше %d.', $at, $name, P::OPTIONS_MAX );
				}
				$json['v'] = $opts;
			} elseif ( $r['opts'] ) {
				$warn( sprintf( '%s: у поля «%s» не бывает значений списка, строки «Значение» пропущены.', $at, $name ) );
			}
			$out[] = array(
				'id'      => $id,
				'name'    => $name,
				'type'    => $type,
				'json'    => $json,
				'options' => array_column( $opts, 'i', 'n' ),
			);
		}
		return array( 'fields' => $out );
	}

	/**
	 * Значение списка из «название | цвет | номер».
	 *
	 * @param string               $text   Строка.
	 * @param string               $fid    Номер поля.
	 * @param array<string,string> $colors Цвета: название или токен → токен.
	 * @return array{i:string,n:string,c:string}
	 */
	private static function read_option( string $text, string $fid, array $colors ): array {
		$parts = explode( ' | ', $text );
		$id    = '';
		$color = 'ink-3';
		if ( count( $parts ) > 1 && P::id_ok( trim( end( $parts ) ) ) ) {
			$id = trim( array_pop( $parts ) );
		}
		if ( count( $parts ) > 1 && isset( $colors[ mb_strtolower( trim( end( $parts ) ) ) ] ) ) {
			$color = $colors[ mb_strtolower( trim( array_pop( $parts ) ) ) ];
		}
		$name = P::line( implode( ' | ', $parts ), P::NAME_MAX + 1 );
		return array(
			'i' => self::ident( $id, 'option|' . $fid . '|' . mb_strtolower( $name ), 'v' ),
			'n' => $name,
			'c' => $color,
		);
	}

	/**
	 * Карточки.
	 *
	 * @param list<array<string,mixed>>         $cards  Разделы карточек.
	 * @param array<string,array<string,mixed>> $byname Поля по названию.
	 * @param array<string,string>              $values Куда складывать ключи.
	 * @param list<string>                      $errors Ошибки.
	 * @param callable                          $warn   Предупреждение.
	 */
	private static function read_cards( array $cards, array $byname, array &$values, array &$errors, callable $warn ): void {
		$prefix = array_keys( $byname );
		usort( $prefix, static fn( $a, $b ) => strlen( $b ) <=> strlen( $a ) );
		$today = gmdate( 'Y-m-d\T00:00:00\Z' );
		$seen  = array();
		$ids   = array();
		foreach ( $cards as $idx => $card ) {
			$title = P::line( $card['title'], P::TITLE_MAX + 1 );
			$at    = sprintf( 'Строка %d', $card['line'] );
			if ( '' === $title ) {
				$errors[] = sprintf( '%s: у карточки нет названия.', $at );
				continue;
			}
			$meta = array(
				'id'    => '',
				'order' => null,
				'fav'   => 0,
				'pin'   => 0,
				'c'     => '',
				'm'     => '',
			);
			foreach ( $card['meta'] as $token ) {
				if ( str_starts_with( $token, 'номер ' ) ) {
					$meta['id'] = trim( substr( $token, strlen( 'номер ' ) ) );
				} elseif ( str_starts_with( $token, 'порядок ' ) ) {
					$meta['order'] = P::int_in( trim( substr( $token, strlen( 'порядок ' ) ) ), -99999, 99999 );
				} elseif ( 'избранная' === $token ) {
					$meta['fav'] = 1;
				} elseif ( 'закреплена' === $token ) {
					$meta['pin'] = 1;
				} elseif ( str_starts_with( $token, 'создана ' ) ) {
					$meta['c'] = trim( substr( $token, strlen( 'создана ' ) ) );
				} elseif ( str_starts_with( $token, 'изменена ' ) ) {
					$meta['m'] = trim( substr( $token, strlen( 'изменена ' ) ) );
				} elseif ( '' !== $token ) {
					$warn( sprintf( '%s: в строке «>» непонятно «%s», пропущено.', $at, Text::line( mb_substr( $token, 0, 30 ) ) ) );
				}
			}
			if ( '' !== $meta['id'] && ! P::id_ok( $meta['id'] ) ) {
				$errors[] = sprintf( '%s: номер карточки «%s» — от 4 до 16 латинских букв в нижнем регистре и цифр.', $at, $title );
				continue;
			}
			$key          = mb_strtolower( $title );
			$seen[ $key ] = ( $seen[ $key ] ?? 0 ) + 1;
			$id           = self::ident( $meta['id'], 'card|' . $key . '|' . $seen[ $key ], 'k' );
			if ( isset( $ids[ $id ] ) ) {
				$errors[] = sprintf( '%s: номер карточки «%s» уже у другой карточки.', $at, $title );
				continue;
			}
			$ids[ $id ] = true;
			$made       = '' !== $meta['c'] ? $meta['c'] : ( '' !== $meta['m'] ? $meta['m'] : $today );
			$json       = array(
				't' => $title,
				'f' => $meta['fav'],
				'o' => $meta['order'] ?? $idx,
				'c' => $made,
				'm' => '' !== $meta['m'] ? $meta['m'] : $made,
			);
			if ( $meta['pin'] ) {
				$json['p'] = 1;
			}
			$kinds      = array();
			$got        = array();
			foreach ( $card['items'] as $item ) {
				$found = null;
				foreach ( $prefix as $name ) {
					if ( str_starts_with( $item[0], $name . ':' ) ) {
						$found = $name;
						break;
					}
				}
				if ( null === $found ) {
					$warn( sprintf( 'Строка %d: у карточки «%s» нет поля «%s», строка пропущена.', $item[2], $title, Text::line( mb_substr( self::pair( $item[0] )[0], 0, 40 ) ) ) );
					continue;
				}
				if ( isset( $got[ $found ] ) ) {
					$warn( sprintf( 'Строка %d: поле «%s» у карточки «%s» повторяется, взято первое.', $item[2], $found, $title ) );
					continue;
				}
				$got[ $found ] = true;
				$field         = $byname[ $found ];
				$raw           = ltrim( substr( $item[0], strlen( $found ) + 1 ), ' ' );
				$one           = self::read_value( $field, null !== $item[1] ? $item[1] : $raw, null !== $item[1], $title, $item[2], $warn );
				if ( null !== $one ) {
					$kinds[ $one[0] ][ $field['id'] ] = $one[1];
				}
			}
			foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $kind ) {
				if ( ! empty( $kinds[ $kind ] ) ) {
					ksort( $kinds[ $kind ] );
					$json[ $kind ] = $kinds[ $kind ];
				}
			}
			$values[ 'card.' . $id ] = P::encode( $json );
		}
	}

	/**
	 * Значение поля из текста; null — пусто или не принято (с предупреждением).
	 *
	 * @param array<string,mixed> $field Поле.
	 * @param string              $text  Значение (для длинного текста — блок).
	 * @param bool                $block Это блок с отступом.
	 * @param string              $title Название карточки (для сообщения).
	 * @param int                 $no    Строка.
	 * @param callable            $warn  Предупреждение.
	 * @return array{0:string,1:mixed}|null
	 */
	private static function read_value( array $field, string $text, bool $block, string $title, int $no, callable $warn ) {
		$name = $field['name'];
		$bad  = static function ( string $why ) use ( $warn, $no, $name, $title ): ?array {
			$warn( sprintf( 'Строка %d: поле «%s» у карточки «%s»: %s', $no, $name, $title, $why ) );
			return null;
		};
		if ( 'long' === $field['type'] ) {
			if ( '' === trim( $text ) ) {
				return null;
			}
			if ( strlen( $text ) > self::MAX_BLOCK * 4 || Text::length( $text ) > self::MAX_BLOCK ) {
				return $bad( sprintf( 'текст длиннее %d знаков, пропущен.', self::MAX_BLOCK ) );
			}
			return array( 'h', Wall_Text::to_html( $text ) );
		}
		if ( 'prompt' === $field['type'] ) {
			$pt = str_replace( array( "\r\n", "\r" ), "\n", $text );
			if ( '' === trim( $pt ) ) {
				return null;
			}
			if ( strlen( $pt ) > P::PROMPT_MAX * 4 || Text::length( $pt ) > P::PROMPT_MAX ) {
				return $bad( sprintf( 'промт длиннее %d знаков, пропущен.', P::PROMPT_MAX ) );
			}
			return array( 'r', $pt );
		}
		if ( $block ) {
			return $bad( 'многострочный текст бывает только у длинного текста, пропущен.' );
		}
		$text = trim( $text );
		if ( '' === $text ) {
			return null;
		}
		switch ( $field['type'] ) {
			case 'text':
				$one = P::line( self::unesc( $text ), P::TEXT_MAX + 1 );
				return Text::length( $one ) <= P::TEXT_MAX ? array( 'x', $one ) : $bad( sprintf( 'длиннее %d знаков, пропущено.', P::TEXT_MAX ) );
			case 'link':
				$one = self::unesc( $text );
				return P::link_ok( $one ) ? array( 'x', $one ) : $bad( 'ссылка — только http:// или https://, пропущена.' );
			case 'date':
				return P::date_ok( $text ) ? array( 'x', $text ) : $bad( 'дата — ГГГГ-ММ-ДД, пропущена.' );
			case 'number':
				$num = P::number_norm( $text );
				return null !== $num ? array( 'n', $num ) : $bad( 'число — до 12 знаков целой части и до 4 после запятой, пропущено.' );
			case 'check':
				$yes = self::yes( $text );
				return null === $yes ? $bad( 'галочка — «да» или «нет», пропущена.' ) : ( $yes ? array( 'b', 1 ) : null );
			case 'select':
				$id = $field['options'][ P::line( self::unesc( $text ), P::NAME_MAX + 1 ) ] ?? null;
				return null !== $id ? array( 'x', $id ) : $bad( sprintf( 'значения «%s» нет в списке поля, пропущено.', Text::line( mb_substr( $text, 0, 40 ) ) ) );
		}
		$ids = array();
		foreach ( self::split_tags( $text ) as $tag ) {
			$id = $field['options'][ P::line( $tag, P::NAME_MAX + 1 ) ] ?? null;
			if ( null === $id ) {
				$bad( sprintf( 'тега «%s» нет в списке поля, пропущен.', Text::line( mb_substr( $tag, 0, 40 ) ) ) );
				continue;
			}
			$ids[ $id ] = true;
		}
		return $ids ? array( 'g', array_keys( $ids ) ) : null;
	}
}
