<?php
/**
 * Оплаты по этапам проекта (шаг 9.5; ТЗ, 11.11).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Этап оплаты: название, сумма в рублях, срок, состояние, дата оплаты. Этап с направлениями и задачами не связан.
 * Только для владелицы.
 */
final class Payments {

	public const TITLE_MAX     = 255;
	public const AMOUNT_MAX    = 999999999;
	public const MAX           = 100;
	public const STATES        = array( 'planned', 'invoiced', 'paid' );
	public const DEFAULT_STATE = 'planned';

	/**
	 * Этап по id.
	 *
	 * @param int $id Этап.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'payments' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, project_id, title, amount, due_on, state, paid_on, position FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Состояние блока: этапы по порядку, «Получено» (сумма оплаченных) и «Всего по этапам».
	 *
	 * @param int $project_id Проект.
	 * @return array{items:list<array<string,mixed>>,received:int,total:int,today:string}
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'payments' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, project_id, title, amount, due_on, state, paid_on, position FROM $table WHERE project_id = %d ORDER BY position, id", $project_id ), ARRAY_A );
		$items = array();
		$paid  = 0;
		$total = 0;
		foreach ( $rows ? $rows : array() as $raw ) {
			$row     = self::cast( $raw );
			$total  += $row['amount'];
			$paid   += 'paid' === $row['state'] ? $row['amount'] : 0;
			$items[] = array(
				'id'      => $row['id'],
				'title'   => $row['title'],
				'amount'  => $row['amount'],
				'due_on'  => $row['due_on'],
				'state'   => $row['state'],
				'paid_on' => $row['paid_on'],
			);
		}
		return array(
			'items'    => $items,
			'received' => $paid,
			'total'    => $total,
			'today'    => Calendar::today(),
		);
	}

	/**
	 * Проверка полей этапа. Дата оплаты хранится только у оплаченного: у остальных состояний она сбрасывается; у
	 * оплаченного без даты — сегодня; в будущем — отказ.
	 *
	 * @param array<string,mixed> $fields Поля запроса: title, amount, due_on, state, paid_on (есть только присланные).
	 * @param array<string,mixed> $base   Значения до правки (для новой — пустой список).
	 * @return array<string,mixed>|\WP_Error Полный набор title, amount, due_on, state, paid_on.
	 */
	public static function merge( array $fields, array $base ) {
		$out = array(
			'title'   => $base['title'] ?? '',
			'amount'  => $base['amount'] ?? 0,
			'due_on'  => $base['due_on'] ?? null,
			'state'   => $base['state'] ?? self::DEFAULT_STATE,
			'paid_on' => $base['paid_on'] ?? null,
		);
		if ( array_key_exists( 'title', $fields ) ) {
			$out['title'] = (string) $fields['title'];
		}
		if ( array_key_exists( 'amount', $fields ) ) {
			$out['amount'] = (int) $fields['amount'];
		}
		if ( array_key_exists( 'due_on', $fields ) ) {
			$due = null === $fields['due_on'] || '' === $fields['due_on'] ? null : Calendar::date( $fields['due_on'] );
			if ( null === $due && null !== $fields['due_on'] && '' !== $fields['due_on'] ) {
				return Db::bad( 'office_bad_date', 'Срок: нужна дата.' );
			}
			$out['due_on'] = $due;
		}
		if ( array_key_exists( 'state', $fields ) ) {
			if ( ! in_array( $fields['state'], self::STATES, true ) ) {
				return Db::bad( 'office_bad_state', 'Состояние: запланировано, счёт выставлен или оплачено.' );
			}
			$out['state'] = $fields['state'];
		}
		if ( array_key_exists( 'paid_on', $fields ) ) {
			$paid = null === $fields['paid_on'] || '' === $fields['paid_on'] ? null : Calendar::date( $fields['paid_on'] );
			if ( null === $paid && null !== $fields['paid_on'] && '' !== $fields['paid_on'] ) {
				return Db::bad( 'office_bad_date', 'Дата оплаты: нужна дата.' );
			}
			$out['paid_on'] = $paid;
		}
		if ( $out['amount'] < 1 || $out['amount'] > self::AMOUNT_MAX ) {
			return Db::bad( 'office_bad_amount', sprintf( 'Сумма: целое число рублей от 1 до %s.', number_format( self::AMOUNT_MAX, 0, '', ' ' ) ) );
		}
		if ( 'paid' !== $out['state'] ) {
			$out['paid_on'] = null;
		} elseif ( null === $out['paid_on'] ) {
			$out['paid_on'] = Calendar::today();
		} elseif ( $out['paid_on'] > Calendar::today() ) {
			return Db::bad( 'office_bad_date', 'Дата оплаты не может быть в будущем.' );
		}
		return $out;
	}

	/**
	 * Новый этап в конце списка.
	 *
	 * @param int                 $project_id Проект.
	 * @param array<string,mixed> $values     Результат merge().
	 * @return array<string,mixed>|\WP_Error Состояние блока с ключом `id` нового этапа.
	 */
	public static function create( int $project_id, array $values ) {
		global $wpdb;
		$table = Schema::table( 'payments' );
		if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE project_id = %d", $project_id ) ) >= self::MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'Этапов не больше %d.', self::MAX ) );
		}
		$position = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE project_id = %d", $project_id ) );
		$now      = Schema::now();
		$ok       = $wpdb->insert(
			$table,
			array(
				'project_id' => $project_id,
				'title'      => $values['title'],
				'amount'     => $values['amount'],
				'due_on'     => $values['due_on'],
				'state'      => $values['state'],
				'paid_on'    => $values['paid_on'],
				'position'   => $position,
				'created_at' => $now,
				'updated_at' => $now,
			),
			array( '%d', '%s', '%d', '%s', '%s', '%s', '%d', '%s', '%s' )
		);
		if ( ! $ok ) {
			return Rest\Base::db_error();
		}
		$id = (int) $wpdb->insert_id;
		Nodes::touch( $project_id );
		return array( 'id' => $id ) + self::for_project( $project_id );
	}

	/**
	 * Сохраняет результат merge().
	 *
	 * @param array<string,mixed> $row    Этап до правки.
	 * @param array<string,mixed> $values Результат merge().
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function update( array $row, array $values ) {
		global $wpdb;
		$data = $values + array( 'updated_at' => Schema::now() );
		if ( false === $wpdb->update( Schema::table( 'payments' ), $data, array( 'id' => $row['id'] ), array( '%s', '%d', '%s', '%s', '%s', '%s' ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $row['project_id'] );
		return self::for_project( $row['project_id'] );
	}

	/**
	 * Удаляет этап.
	 *
	 * @param array<string,mixed> $row Этап.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function delete( array $row ) {
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'payments' ), array( 'id' => $row['id'] ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $row['project_id'] );
		return self::for_project( $row['project_id'] );
	}

	/**
	 * Новый порядок: полный список id проекта без повторов.
	 *
	 * @param int   $project_id Проект.
	 * @param int[] $ids        Этапы в новом порядке.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function reorder( int $project_id, array $ids ) {
		global $wpdb;
		$table    = Schema::table( 'payments' );
		$existing = array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE project_id = %d", $project_id ) ) );
		$given    = array_map( 'intval', $ids );
		$sorted   = $given;
		sort( $sorted );
		sort( $existing );
		if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::conflict( 'office_reorder_mismatch', 'Список устарел. Обнови страницу.' );
		}
		$done = Db::transaction(
			static function () use ( $wpdb, $table, $given ) {
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return true;
			}
		);
		return is_wp_error( $done ) ? $done : self::for_project( $project_id );
	}

	/**
	 * Этапы удаляемого проекта. Внутри транзакции.
	 *
	 * @param int $project_id Проект.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_project( int $project_id ): void {
		global $wpdb;
		Db::ok( $wpdb->delete( Schema::table( 'payments' ), array( 'project_id' => $project_id ), array( '%d' ) ) );
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		return array(
			'id'         => (int) $row['id'],
			'project_id' => (int) $row['project_id'],
			'title'      => (string) $row['title'],
			'amount'     => (int) $row['amount'],
			'due_on'     => empty( $row['due_on'] ) ? null : (string) $row['due_on'],
			'state'      => in_array( $row['state'], self::STATES, true ) ? (string) $row['state'] : self::DEFAULT_STATE,
			'paid_on'    => empty( $row['paid_on'] ) ? null : (string) $row['paid_on'],
			'position'   => (int) $row['position'],
		);
	}
}
