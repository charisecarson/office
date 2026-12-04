<?php
/**
 * Страницы «Стена»: состояние страницы и правка полей, карточек и настроек (поверх общего хранилища Tools).
 *
 * @package Office\Core
 */

namespace Office\Core;

use Office\Core\Tool_Pages\Wall_Page as P;

defined( 'ABSPATH' ) || exit;

/**
 * Все записи идут одним пакетом через Tools::write: ключи, значения и целостность проверяет страница (Wall_Page::clean_value и
 * check_write_for) внутри транзакции. Здесь — разбор запроса, подсчёт затронутых карточек и подтверждение (confirm).
 * Смена типа поля и удаление поля или значения списка, при которых у карточек пропадут значения, без confirm не выполняются:
 * ответ 409 office_wall_confirm с числом затронутых карточек (data.affected). Значения, которые переходят в новый тип без потерь
 * (текст в длинный текст, выбор в теги и т. п.), переносятся без подтверждения. Данные для правки читаются до транзакции записи;
 * владелица одна, а итоговое состояние check_write_for всё равно проверяет заново.
 */
final class Tool_Wall {

	/**
	 * Родные пределы страницы, которые нужны экрану.
	 *
	 * @return array<string,int>
	 */
	public static function limits(): array {
		return array(
			'fields'  => P::FIELDS_MAX,
			'filters' => P::FILTERS_MAX,
			'options' => P::OPTIONS_MAX,
			'cards'   => P::CARDS_MAX,
			'title'   => P::TITLE_MAX,
			'tab'     => P::TAB_MAX,
			'name'    => P::NAME_MAX,
			'text'    => P::TEXT_MAX,
			'prompt'  => P::PROMPT_MAX,
			'html'    => P::HTML_MAX,
		);
	}

	/**
	 * Страница целиком: настройки, поля, карточки.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @return array<string,mixed>
	 */
	public static function state( array $inst ): array {
		$values = Tools::values( $inst )['values'];
		$fields = self::fields( $values );
		$group  = $values['cfg.group'] ?? null;
		$icon   = $values['cfg.icon'] ?? null;
		return array(
			'settings' => array(
				'title' => $values['cfg.title'] ?? $inst['page']->title(),
				'tab'   => $values['cfg.tab'] ?? '',
				'tab_default' => $inst['page']->title(),
				'icon'  => isset( $icon, Tools::ICONS[ $icon ] ) ? $icon : $inst['page']->icon(),
				'group' => null !== $group && isset( $fields[ $group ] ) ? $group : null,
			),
			'fields'   => array_values( $fields ),
			'cards'    => array_values( self::cards( $values, $fields ) ),
			'limits'   => self::limits(),
			'types'    => array_keys( P::TYPES ),
			'colors'   => P::COLORS,
			'color_names' => P::COLOR_NAMES,
		);
	}

	/**
	 * Поля в порядке показа.
	 *
	 * @param array<string,string> $values Значения страницы.
	 * @return array<string,array<string,mixed>>
	 */
	private static function fields( array $values ): array {
		$raw = P::fields_of( $values );
		uksort(
			$raw,
			static fn( $a, $b ) => ( (int) $raw[ $a ]['o'] <=> (int) $raw[ $b ]['o'] ) ?: strcmp( $a, $b )
		);
		$out = array();
		foreach ( $raw as $id => $f ) {
			$out[ $id ] = array(
				'id'      => (string) $id,
				'name'    => (string) $f['n'],
				'type'    => (string) $f['y'],
				'filter'  => ! empty( $f['f'] ),
				'card'    => ! empty( $f['k'] ),
				'options' => array_map(
					static fn( $o ) => array(
						'id'    => (string) $o['i'],
						'name'  => (string) $o['n'],
						'color' => 'tags' === (string) $f['y'] ? 'ink-3' : (string) $o['c'],
					),
					(array) ( $f['v'] ?? array() )
				),
			);
		}
		return $out;
	}

	/**
	 * Карточки в порядке «вручную».
	 *
	 * @param array<string,string>              $values Значения страницы.
	 * @param array<string,array<string,mixed>> $fields Поля.
	 * @return array<string,array<string,mixed>>
	 */
	private static function cards( array $values, array $fields ): array {
		$raw = array();
		foreach ( $values as $key => $value ) {
			$split = P::split_key( (string) $key );
			$card  = $split && 'card' === $split[0] ? P::object( (string) $value ) : null;
			if ( $card ) {
				$raw[ $split[1] ] = $card;
			}
		}
		uksort(
			$raw,
			static fn( $a, $b ) => ( (int) $raw[ $a ]['o'] <=> (int) $raw[ $b ]['o'] ) ?: strcmp( $a, $b )
		);
		$out = array();
		foreach ( $raw as $id => $c ) {
			$out[ $id ] = self::shape_card( $id, $c, $fields );
		}
		return $out;
	}

	/**
	 * Ответ о карточке: значения по полям в удобном виде (текст, HTML очищенного описания, число, true, список id).
	 *
	 * @param string                            $id     Id карточки.
	 * @param array<string,mixed>               $c      Карточка.
	 * @param array<string,array<string,mixed>> $fields Поля.
	 * @return array<string,mixed>
	 */
	private static function shape_card( string $id, array $c, array $fields ): array {
		$vals = array();
		foreach ( self::card_values( $c ) as $fid => $entry ) {
			if ( ! isset( $fields[ $fid ] ) ) {
				continue;
			}
			$val           = $entry[1];
			$vals[ $fid ] = 'n' === $entry[0] ? 0 + $val : ( 'b' === $entry[0] ? true : $val );
		}
		return array(
			'id'       => $id,
			'title'    => (string) $c['t'],
			'fav'      => ! empty( $c['f'] ),
			'pin'      => ! empty( $c['p'] ),
			'order'    => (int) $c['o'],
			'created'  => (string) $c['c'],
			'modified' => (string) $c['m'],
			'values'   => $vals ? $vals : new \stdClass(),
		);
	}

	/**
	 * Значения карточки: поле => [род, значение].
	 *
	 * @param array<string,mixed> $c Карточка.
	 * @return array<string,array{0:string,1:mixed}>
	 */
	private static function card_values( array $c ): array {
		$out = array();
		foreach ( array( 'x', 'h', 'r', 'n', 'b', 'g' ) as $kind ) {
			foreach ( (array) ( $c[ $kind ] ?? array() ) as $fid => $val ) {
				$out[ (string) $fid ] = array( $kind, $val );
			}
		}
		return $out;
	}

	/**
	 * JSON карточки из частей.
	 *
	 * @param array<string,mixed>                $head Название и служебные поля (t, f, o, c, m).
	 * @param array<string,array{0:string,1:mixed}> $vals Значения: поле => [род, значение].
	 */
	private static function build_card( array $head, array $vals ): string {
		$out = array(
			't' => $head['t'],
			'f' => (int) $head['f'],
			'o' => (int) $head['o'],
			'c' => $head['c'],
			'm' => $head['m'],
		);
		if ( ! empty( $head['p'] ) ) {
			$out['p'] = 1;
		}
		foreach ( $vals as $fid => $entry ) {
			$out[ $entry[0] ][ $fid ] = $entry[1];
		}
		return P::encode( $out );
	}

	/**
	 * Новый идентификатор: 10 знаков a–z, 0–9, которых ещё нет среди $taken.
	 *
	 * @param array<string,mixed> $taken Занятые id (ключи).
	 */
	private static function new_id( array $taken ): string {
		$abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
		do {
			$id = '';
			for ( $i = 0; $i < 10; $i++ ) {
				$id .= $abc[ random_int( 0, 35 ) ];
			}
		} while ( isset( $taken[ $id ] ) );
		return $id;
	}

	/**
	 * Момент «сейчас» в формате карточки.
	 */
	private static function now(): string {
		return gmdate( 'Y-m-d\TH:i:s\Z' );
	}

	/**
	 * Запись пакета.
	 *
	 * @param array{id:int,project_id:int,page:Tool_Page} $inst    Страница проекта.
	 * @param array<string,?string>                       $changes Изменения.
	 * @param int                                         $user    Кто меняет.
	 * @return true|\WP_Error
	 */
	private static function commit( array $inst, array $changes, int $user ) {
		if ( ! $changes ) {
			return true;
		}
		$done = Tools::write( $inst, $changes, $user );
		return is_wp_error( $done ) ? $done : true;
	}

	/**
	 * Настройки страницы: название, вкладка, значок, группировка. Пустое значение или null возвращает умолчание.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param array<string,mixed>                                    $in   Запрос: title, tab, icon, group.
	 * @param int                                                    $user Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function save_settings( array $inst, array $in, int $user ) {
		$changes = array();
		foreach ( array( 'title', 'tab', 'icon', 'group' ) as $name ) {
			if ( ! array_key_exists( $name, $in ) ) {
				continue;
			}
			$value = $in[ $name ];
			if ( null !== $value && ! is_string( $value ) ) {
				return Db::bad( 'office_tool_value', 'Настройки: значения — строки.' );
			}
			$changes[ 'cfg.' . $name ] = null === $value || '' === trim( $value ) ? null : $value;
		}
		$done = self::commit( $inst, $changes, $user );
		return is_wp_error( $done ) ? $done : self::state( $inst )['settings'];
	}

	/**
	 * Значения списка из запроса: {id?, name, color}; id недостающим выдаёт сервер.
	 *
	 * @param mixed $list Список.
	 * @return list<array{i:string,n:string,c:string}>|\WP_Error
	 */
	private static function options_in( $list ) {
		if ( ! is_array( $list ) || ! array_is_list( $list ) || count( $list ) > P::OPTIONS_MAX ) {
			return Db::bad( 'office_tool_value', sprintf( 'Значения списка — список, не длиннее %d.', P::OPTIONS_MAX ) );
		}
		$taken = array();
		foreach ( $list as $opt ) {
			if ( is_array( $opt ) && P::id_ok( $opt['id'] ?? null ) ) {
				$taken[ $opt['id'] ] = true;
			}
		}
		$out = array();
		foreach ( $list as $opt ) {
			if ( ! is_array( $opt ) ) {
				return Db::bad( 'office_tool_value', 'Значение списка — объект.' );
			}
			$id = $opt['id'] ?? null;
			if ( null === $id || '' === $id ) {
				$id           = self::new_id( $taken );
				$taken[ $id ] = true;
			}
			$out[] = array(
				'i' => $id,
				'n' => $opt['name'] ?? '',
				'c' => $opt['color'] ?? 'ink-3',
			);
		}
		return $out;
	}

	/**
	 * Новое поле.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param array<string,mixed>                                    $in   Запрос: name, type, filter, card, options.
	 * @param int                                                    $user Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_field( array $inst, array $in, int $user ) {
		$values = Tools::values( $inst )['values'];
		$raw    = P::fields_of( $values );
		$order  = 0;
		foreach ( $raw as $f ) {
			$order = max( $order, (int) $f['o'] + 1 );
		}
		$type = $in['type'] ?? '';
		$list = is_string( $type ) && in_array( $type, P::SELECT_TYPES, true );
		$new  = array(
			'n' => $in['name'] ?? '',
			'y' => $type,
			'o' => min( $order, 99999 ),
			'f' => ! empty( $in['filter'] ) ? 1 : 0,
			'k' => ! empty( $in['card'] ) ? 1 : 0,
		);
		if ( ! empty( $in['options'] ) && ! $list ) {
			return Db::bad( 'office_tool_value', 'Значения списка бывают только у полей «Выбор» и «Теги».' );
		}
		if ( $list ) {
			$options = self::options_in( $in['options'] ?? array() );
			if ( is_wp_error( $options ) ) {
				return $options;
			}
			$new['v'] = $options;
		}
		$id   = self::new_id( $raw );
		$json = P::encode( $new );
		$done = self::commit( $inst, array( 'field.' . $id => $json ), $user );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		return array( 'field' => self::fields( Tools::values( $inst )['values'] )[ $id ] );
	}

	/**
	 * Правка поля: название, тип, признаки, значения списка. Если у карточек что-то пропадает, нужен confirm.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst    Страница проекта.
	 * @param string                                                 $fid     Поле.
	 * @param array<string,mixed>                                    $in      Запрос: name, type, filter, card, options.
	 * @param bool                                                   $confirm Подтверждение очистки значений.
	 * @param int                                                    $user    Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update_field( array $inst, string $fid, array $in, bool $confirm, int $user ) {
		$values = Tools::values( $inst )['values'];
		$raw    = P::fields_of( $values );
		$old    = $raw[ $fid ] ?? null;
		if ( ! $old ) {
			return Rest\Base::not_found( 'Поля нет. Обнови страницу.' );
		}
		$new      = $old;
		$new_type = $old['y'];
		if ( array_key_exists( 'name', $in ) ) {
			$new['n'] = $in['name'];
		}
		if ( array_key_exists( 'type', $in ) ) {
			if ( ! is_string( $in['type'] ) || ! isset( P::TYPES[ $in['type'] ] ) ) {
				return Db::bad( 'office_tool_value', 'Тип поля: выбери из списка.' );
			}
			$new_type = $in['type'];
		}
		$list = in_array( $new_type, P::SELECT_TYPES, true );
		if ( $new_type !== $old['y'] ) {
			$new['y'] = $new_type;
			if ( ! in_array( $new_type, P::FILTER_TYPES, true ) ) {
				$new['f'] = 0;
			}
			if ( ! $list ) {
				unset( $new['v'] );
			} elseif ( ! isset( $new['v'] ) ) {
				$new['v'] = array();
			}
		}
		if ( array_key_exists( 'filter', $in ) ) {
			$new['f'] = ! empty( $in['filter'] ) ? 1 : 0;
		}
		if ( array_key_exists( 'card', $in ) ) {
			$new['k'] = ! empty( $in['card'] ) ? 1 : 0;
		}
		if ( array_key_exists( 'options', $in ) ) {
			if ( ! $list ) {
				return Db::bad( 'office_tool_value', 'Значения списка бывают только у полей «Выбор» и «Теги».' );
			}
			$options = self::options_in( $in['options'] );
			if ( is_wp_error( $options ) ) {
				return $options;
			}
			$new['v'] = $options;
		}
		$json = P::encode( $new );
		$ok   = $inst['page']->clean_value( 'field.' . $fid, $json );
		if ( is_wp_error( $ok ) ) {
			return $ok;
		}
		$new = P::object( $ok );

		$changes  = array( 'field.' . $fid => $ok );
		$affected = 0;
		foreach ( self::raw_cards( $values ) as $cid => $card ) {
			$vals  = self::card_values( $card );
			$entry = $vals[ $fid ] ?? null;
			if ( ! $entry ) {
				continue;
			}
			$res = self::convert( $old, $new, $entry );
			if ( ! $res['changed'] ) {
				continue;
			}
			$affected += $res['lost'] ? 1 : 0;
			if ( null === $res['entry'] ) {
				unset( $vals[ $fid ] );
			} else {
				$vals[ $fid ] = $res['entry'];
			}
			$changes[ 'card.' . $cid ] = self::build_card( $card, $vals );
		}
		if ( $affected > 0 && ! $confirm ) {
			return self::need_confirm( $affected, 'Изменение очистит значения этого поля у карточек: ' . $affected . '. Подтверди, чтобы продолжить.' );
		}
		$group = $values['cfg.group'] ?? null;
		if ( $group === $fid && ! in_array( $new_type, array( 'select', 'tags', 'check' ), true ) ) {
			$changes['cfg.group'] = null;
		}
		$done = self::commit( $inst, $changes, $user );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		return array(
			'field'    => self::fields( Tools::values( $inst )['values'] )[ $fid ],
			'affected' => $affected,
		);
	}

	/**
	 * Удаление поля: значения у карточек удаляются; если они есть, нужен confirm.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst    Страница проекта.
	 * @param string                                                 $fid     Поле.
	 * @param bool                                                   $confirm Подтверждение.
	 * @param int                                                    $user    Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function delete_field( array $inst, string $fid, bool $confirm, int $user ) {
		$values = Tools::values( $inst )['values'];
		if ( ! isset( P::fields_of( $values )[ $fid ] ) ) {
			return Rest\Base::not_found( 'Поля нет. Обнови страницу.' );
		}
		$changes  = array( 'field.' . $fid => null );
		$affected = 0;
		foreach ( self::raw_cards( $values ) as $cid => $card ) {
			$vals = self::card_values( $card );
			if ( ! isset( $vals[ $fid ] ) ) {
				continue;
			}
			++$affected;
			unset( $vals[ $fid ] );
			$changes[ 'card.' . $cid ] = self::build_card( $card, $vals );
		}
		if ( $affected > 0 && ! $confirm ) {
			return self::need_confirm( $affected, 'У карточек пропадут значения этого поля: ' . $affected . '. Подтверди удаление.' );
		}
		if ( ( $values['cfg.group'] ?? null ) === $fid ) {
			$changes['cfg.group'] = null;
		}
		$done = self::commit( $inst, $changes, $user );
		return is_wp_error( $done ) ? $done : array(
			'deleted'  => true,
			'affected' => $affected,
		);
	}

	/**
	 * Ответ «нужно подтверждение».
	 *
	 * @param int    $affected Сколько карточек затронуто.
	 * @param string $message  Сообщение.
	 */
	private static function need_confirm( int $affected, string $message ): \WP_Error {
		return Db::conflict(
			'office_wall_confirm',
			$message,
			array(
				'affected'     => $affected,
				'need_confirm' => true,
			)
		);
	}

	/**
	 * Переносит значение поля при правке поля.
	 *
	 * @param array<string,mixed>   $old   Поле до правки.
	 * @param array<string,mixed>   $new   Поле после правки.
	 * @param array{0:string,1:mixed} $entry Значение карточки: [род, значение].
	 * @return array{entry:?array{0:string,1:mixed},changed:bool,lost:bool} entry — новое значение (null — удалить), lost — что-то потеряно.
	 */
	private static function convert( array $old, array $new, array $entry ): array {
		$ot   = (string) $old['y'];
		$nt   = (string) $new['y'];
		$val  = $entry[1];
		$none = array(
			'entry'   => null,
			'changed' => true,
			'lost'    => true,
		);
		$keep = array(
			'entry'   => $entry,
			'changed' => false,
			'lost'    => false,
		);
		$to   = static fn( string $kind, $v ): array => array(
			'entry'   => array( $kind, $v ),
			'changed' => true,
			'lost'    => false,
		);
		$old_ids = array_column( (array) ( $old['v'] ?? array() ), 'n', 'i' );
		$new_ids = array_column( (array) ( $new['v'] ?? array() ), 'n', 'i' );

		if ( $ot === $nt ) {
			if ( 'select' === $nt ) {
				return isset( $new_ids[ $val ] ) ? $keep : $none;
			}
			if ( 'tags' === $nt ) {
				$left = array_values( array_filter( (array) $val, static fn( $id ) => isset( $new_ids[ $id ] ) ) );
				if ( count( $left ) === count( (array) $val ) ) {
					return $keep;
				}
				return $left ? array(
					'entry'   => array( 'g', $left ),
					'changed' => true,
					'lost'    => true,
				) : $none;
			}
			return $keep;
		}

		switch ( $ot . '>' . $nt ) {
			case 'text>long':
				return $to( 'h', '<p>' . htmlspecialchars( (string) $val, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' ) . '</p>' );
			case 'text>prompt':
				return $to( 'r', (string) $val );
			case 'prompt>text':
				$text = P::line( (string) $val, P::TEXT_MAX + 1 );
				return '' !== $text && Text::length( $text ) <= P::TEXT_MAX ? $to( 'x', $text ) : $none;
			case 'prompt>long':
				return $to( 'h', '<div data-type="prompt" data-title=""><pre>' . htmlspecialchars( (string) $val, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' ) . '</pre></div>' );
			case 'long>text':
				if ( 1 === preg_match( '~^<p>([^<>]*)</p>\z~D', (string) $val, $m ) ) {
					$text = P::line( html_entity_decode( $m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8' ), P::TEXT_MAX + 1 );
					return '' !== $text && Text::length( $text ) <= P::TEXT_MAX ? $to( 'x', $text ) : $none;
				}
				return $none;
			case 'text>link':
				return P::link_ok( $val ) ? $to( 'x', $val ) : $none;
			case 'text>date':
				return P::date_ok( $val ) ? $to( 'x', $val ) : $none;
			case 'text>number':
				$num = P::number_norm( $val );
				return null !== $num ? $to( 'n', $num ) : $none;
			case 'link>text':
			case 'date>text':
				return $to( 'x', $val );
			case 'number>text':
				return $to( 'x', (string) $val );
			case 'select>tags':
				return isset( $new_ids[ $val ] ) ? $to( 'g', array( $val ) ) : $none;
			case 'tags>select':
				return 1 === count( (array) $val ) && isset( $new_ids[ ( (array) $val )[0] ] ) ? $to( 'x', ( (array) $val )[0] ) : $none;
			case 'select>text':
				$text = P::line( $old_ids[ $val ] ?? '', P::TEXT_MAX + 1 );
				return '' !== $text ? $to( 'x', $text ) : $none;
			case 'tags>text':
				$text = P::line( implode( ', ', array_map( static fn( $id ) => $old_ids[ $id ] ?? '', (array) $val ) ), P::TEXT_MAX + 1 );
				return '' !== $text && Text::length( $text ) <= P::TEXT_MAX ? $to( 'x', $text ) : $none;
		}
		return $none;
	}

	/**
	 * Порядок полей: список всех id в новом порядке.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param array<int,mixed>                                       $ids  Id полей.
	 * @param int                                                    $user Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function order_fields( array $inst, array $ids, int $user ) {
		$values = Tools::values( $inst )['values'];
		$raw    = P::fields_of( $values );
		$ids    = array_map( 'strval', $ids );
		$sorted = array_map( 'strval', array_keys( $raw ) );
		$check  = $ids;
		sort( $sorted );
		sort( $check );
		if ( $sorted !== $check ) {
			return Db::bad( 'office_wall_order', 'Порядок полей: пришли все поля, каждое один раз. Обнови страницу.' );
		}
		$changes = array();
		foreach ( $ids as $i => $id ) {
			if ( (int) $raw[ $id ]['o'] !== $i ) {
				$raw[ $id ]['o']           = $i;
				$changes[ 'field.' . $id ] = P::encode( $raw[ $id ] );
			}
		}
		$done = self::commit( $inst, $changes, $user );
		return is_wp_error( $done ) ? $done : array( 'fields' => array_values( self::fields( Tools::values( $inst )['values'] ) ) );
	}

	/**
	 * Карточки из значений страницы (разобранные JSON).
	 *
	 * @param array<string,string> $values Значения страницы.
	 * @return array<string,array<string,mixed>>
	 */
	private static function raw_cards( array $values ): array {
		$raw = array();
		foreach ( $values as $key => $value ) {
			$split = P::split_key( (string) $key );
			$card  = $split && 'card' === $split[0] ? P::object( (string) $value ) : null;
			if ( $card ) {
				$raw[ $split[1] ] = $card;
			}
		}
		return $raw;
	}

	/**
	 * Значение поля из запроса: проверка по типу и приведение к роду хранения. null — пусто (значение снимается).
	 *
	 * @param array<string,mixed> $field Поле.
	 * @param mixed               $raw   Значение из запроса.
	 * @return array{0:string,1:mixed}|null|\WP_Error
	 */
	private static function normalize( array $field, $raw ) {
		$type = (string) $field['y'];
		$name = Text::line( mb_substr( (string) $field['n'], 0, 40 ) );
		$bad  = static fn( string $why ) => Db::bad( 'office_wall_value', sprintf( 'Поле «%s»: %s', $name, $why ) );
		$ids  = array_column( (array) ( $field['v'] ?? array() ), 'i' );
		if ( null === $raw || '' === $raw ) {
			return null;
		}
		switch ( $type ) {
			case 'text':
				if ( ! is_string( $raw ) ) {
					return $bad( 'нужна строка.' );
				}
				$text = P::line( $raw, P::TEXT_MAX + 1 );
				return Text::length( $text ) <= P::TEXT_MAX ? ( '' === $text ? null : array( 'x', $text ) ) : $bad( sprintf( 'не длиннее %d знаков.', P::TEXT_MAX ) );
			case 'long':
				if ( ! is_string( $raw ) ) {
					return $bad( 'нужна строка.' );
				}
				$html = Sanitizer::clean( $raw, false, true, true );
				if ( Sanitizer::is_blank( $html ) ) {
					return null;
				}
				return Text::length( $html ) <= P::HTML_MAX ? array( 'h', $html ) : $bad( sprintf( 'после очистки не длиннее %d знаков.', P::HTML_MAX ) );
			case 'prompt':
				if ( ! is_string( $raw ) ) {
					return $bad( 'нужна строка.' );
				}
				$text = str_replace( array( "\r\n", "\r" ), "\n", $raw );
				if ( '' === trim( $text ) ) {
					return null;
				}
				return Text::length( $text ) <= P::PROMPT_MAX ? array( 'r', $text ) : $bad( sprintf( 'не длиннее %d знаков.', P::PROMPT_MAX ) );
			case 'link':
				return P::link_ok( $raw ) ? array( 'x', $raw ) : $bad( 'допустимы только ссылки http:// и https:// (до ' . P::LINK_MAX . ' знаков).' );
			case 'date':
				return P::date_ok( $raw ) ? array( 'x', $raw ) : $bad( 'нужна настоящая дата ГГГГ-ММ-ДД.' );
			case 'number':
				$num = P::number_norm( $raw );
				return null !== $num ? array( 'n', $num ) : $bad( 'число до 12 знаков целой части и до 4 после запятой.' );
			case 'check':
				if ( true === $raw || 1 === $raw || '1' === $raw ) {
					return array( 'b', 1 );
				}
				return false === $raw || 0 === $raw || '0' === $raw ? null : $bad( 'галочка — да или нет.' );
			case 'select':
				return is_string( $raw ) && in_array( $raw, $ids, true ) ? array( 'x', $raw ) : $bad( 'значения нет в списке поля.' );
		}
		if ( ! is_array( $raw ) || ! array_is_list( $raw ) || count( $raw ) > P::OPTIONS_MAX ) {
			return $bad( 'теги — список значений поля.' );
		}
		$out = array();
		foreach ( $raw as $id ) {
			if ( ! is_string( $id ) || ! in_array( $id, $ids, true ) ) {
				return $bad( 'тега нет в списке поля.' );
			}
			$out[ $id ] = true;
		}
		return $out ? array( 'g', array_keys( $out ) ) : null;
	}

	/**
	 * Значения из запроса: поле => [род, значение]; пустые не попадают.
	 *
	 * @param array<string,array<string,mixed>> $raw_fields Поля.
	 * @param mixed                             $in         Значения из запроса: поле => значение.
	 * @return array<string,array{0:string,1:mixed}|null>|\WP_Error Поле => значение; null — снять.
	 */
	private static function values_in( array $raw_fields, $in ) {
		if ( ! is_array( $in ) || array_is_list( $in ) && $in ) {
			return Db::bad( 'office_wall_value', 'Значения полей — объект «поле: значение».' );
		}
		$out = array();
		foreach ( $in as $fid => $raw ) {
			$fid = (string) $fid;
			if ( ! isset( $raw_fields[ $fid ] ) ) {
				return Db::bad( 'office_wall_orphan', 'Такого поля нет. Обнови страницу.' );
			}
			$one = self::normalize( $raw_fields[ $fid ], $raw );
			if ( is_wp_error( $one ) ) {
				return $one;
			}
			$out[ $fid ] = $one;
		}
		return $out;
	}

	/**
	 * Новая карточка.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param array<string,mixed>                                    $in   Запрос: title, fav, values.
	 * @param int                                                    $user Кто создаёт.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_card( array $inst, array $in, int $user ) {
		$values = Tools::values( $inst )['values'];
		$fields = P::fields_of( $values );
		$cards  = self::raw_cards( $values );
		$vals   = self::values_in( $fields, $in['values'] ?? array() );
		if ( is_wp_error( $vals ) ) {
			return $vals;
		}
		$order = 0;
		foreach ( $cards as $c ) {
			$order = max( $order, (int) $c['o'] + 1 );
		}
		$now  = self::now();
		$id   = self::new_id( $cards );
		$json = self::build_card(
			array(
				't' => P::line( $in['title'] ?? '', P::TITLE_MAX + 1 ),
				'f' => ! empty( $in['fav'] ) ? 1 : 0,
				'p' => ! empty( $in['pin'] ) ? 1 : 0,
				'o' => min( $order, 99999 ),
				'c' => $now,
				'm' => $now,
			),
			array_filter( $vals )
		);
		$done = self::commit( $inst, array( 'card.' . $id => $json ), $user );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		$values = Tools::values( $inst )['values'];
		return array( 'card' => self::cards( $values, self::fields( $values ) )[ $id ] );
	}

	/**
	 * Правка карточки: название, избранное, закрепление, значения (только перечисленные поля; null или пусто снимает значение).
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param string                                                 $cid  Карточка.
	 * @param array<string,mixed>                                    $in   Запрос: title, fav, values.
	 * @param int                                                    $user Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update_card( array $inst, string $cid, array $in, int $user ) {
		$values = Tools::values( $inst )['values'];
		$card   = self::raw_cards( $values )[ $cid ] ?? null;
		if ( ! $card ) {
			return Rest\Base::not_found( 'Карточки нет. Обнови страницу.' );
		}
		$fields = P::fields_of( $values );
		$vals   = self::card_values( $card );
		if ( array_key_exists( 'values', $in ) ) {
			$set = self::values_in( $fields, $in['values'] );
			if ( is_wp_error( $set ) ) {
				return $set;
			}
			foreach ( $set as $fid => $entry ) {
				if ( null === $entry ) {
					unset( $vals[ $fid ] );
				} else {
					$vals[ $fid ] = $entry;
				}
			}
		}
		$head = array(
			't' => array_key_exists( 'title', $in ) ? P::line( $in['title'], P::TITLE_MAX + 1 ) : $card['t'],
			'f' => array_key_exists( 'fav', $in ) ? ( ! empty( $in['fav'] ) ? 1 : 0 ) : (int) $card['f'],
			'p' => array_key_exists( 'pin', $in ) ? ( ! empty( $in['pin'] ) ? 1 : 0 ) : (int) ( $card['p'] ?? 0 ),
			'o' => (int) $card['o'],
			'c' => $card['c'],
			'm' => max( self::now(), (string) $card['c'] ),
		);
		$done = self::commit( $inst, array( 'card.' . $cid => self::build_card( $head, $vals ) ), $user );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		$values = Tools::values( $inst )['values'];
		return array( 'card' => self::cards( $values, self::fields( $values ) )[ $cid ] );
	}

	/**
	 * Удаление карточки.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param string                                                 $cid  Карточка.
	 * @param int                                                    $user Кто удаляет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function delete_card( array $inst, string $cid, int $user ) {
		$values = Tools::values( $inst )['values'];
		if ( ! isset( self::raw_cards( $values )[ $cid ] ) ) {
			return Rest\Base::not_found( 'Карточки нет. Обнови страницу.' );
		}
		$done = self::commit( $inst, array( 'card.' . $cid => null ), $user );
		return is_wp_error( $done ) ? $done : array( 'deleted' => true );
	}

	/**
	 * Порядок карточек: список id (все или часть). Перечисленные карточки занимают места, которые занимали, в новой очерёдности;
	 * остальные не сдвигаются. Порядок после этого сводится к 0…n−1.
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница проекта.
	 * @param array<int,mixed>                                       $ids  Id карточек.
	 * @param int                                                    $user Кто меняет.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function order_cards( array $inst, array $ids, int $user ) {
		$values = Tools::values( $inst )['values'];
		$cards  = self::raw_cards( $values );
		$ids    = array_map( 'strval', $ids );
		if ( count( $ids ) !== count( array_unique( $ids ) ) || array_diff( $ids, array_keys( $cards ) ) ) {
			return Db::bad( 'office_wall_order', 'Порядок карточек: только существующие карточки, каждая один раз. Обнови страницу.' );
		}
		$seq = array_map( 'strval', array_keys( $cards ) );
		usort( $seq, static fn( $a, $b ) => ( (int) $cards[ $a ]['o'] <=> (int) $cards[ $b ]['o'] ) ?: strcmp( $a, $b ) );
		$slots = array();
		foreach ( $seq as $i => $id ) {
			if ( in_array( $id, $ids, true ) ) {
				$slots[] = $i;
			}
		}
		foreach ( $slots as $n => $slot ) {
			$seq[ $slot ] = $ids[ $n ];
		}
		$changes = array();
		foreach ( $seq as $i => $id ) {
			if ( (int) $cards[ $id ]['o'] !== $i ) {
				$cards[ $id ]['o']       = $i;
				$changes[ 'card.' . $id ] = P::encode( $cards[ $id ] );
			}
		}
		$done = self::commit( $inst, $changes, $user );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		$values = Tools::values( $inst )['values'];
		return array( 'cards' => array_values( self::cards( $values, self::fields( $values ) ) ) );
	}
}
