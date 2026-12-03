<?php
/**
 * Фокус-сессии над задачей (шаг 9.4; ТЗ, 11.12).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- своя таблица, имя из Schema::table(), списки id приведены к int.

/**
 * Запись о завершённой или остановленной фокус-сессии: задача, день в часовом поясе сайта, фактические минуты.
 * Записи личные: чужая отвечает как несуществующая. Вручную время не вводится: запись создаёт только таймер.
 */
final class Focus {

	public const MINUTES_MAX = 45;
	public const LIST_MAX    = 100;
	public const PAST_MAX    = 31 * DAY_IN_SECONDS;
	public const AHEAD_MAX   = DAY_IN_SECONDS;

	/**
	 * Запись для ответа API.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array{id:int,day:string,minutes:int}
	 */
	private static function shape( array $row ): array {
		return array(
			'id'      => (int) $row['id'],
			'day'     => (string) $row['day'],
			'minutes' => (int) $row['minutes'],
		);
	}

	/**
	 * «План и факт» задачи: оценка, сумма минут по всем сессиям, их число и последние записи (сначала новые).
	 *
	 * @param int $user_id Пользователь.
	 * @param int $node_id Задача или подзадача.
	 * @return array<string,mixed>
	 */
	public static function for_node( int $user_id, int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'focus_sessions' );
		$node  = Nodes::row( $node_id );
		$sum   = $wpdb->get_row( $wpdb->prepare( "SELECT COUNT(*) AS n, COALESCE(SUM(minutes), 0) AS total FROM $table WHERE user_id = %d AND node_id = %d", $user_id, $node_id ), ARRAY_A );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, day, minutes FROM $table WHERE user_id = %d AND node_id = %d ORDER BY started_at DESC, id DESC LIMIT %d", $user_id, $node_id, self::LIST_MAX ), ARRAY_A );
		return array(
			'node_id'      => $node_id,
			'today'        => Calendar::today(),
			'estimate_min' => isset( $node['estimate_min'] ) ? (int) $node['estimate_min'] : null,
			'total_min'    => (int) ( $sum['total'] ?? 0 ),
			'count'        => (int) ( $sum['n'] ?? 0 ),
			'sessions'     => array_map( array( self::class, 'shape' ), $rows ? $rows : array() ),
		);
	}

	/**
	 * Записывает сессию. Повторная отправка той же сессии (та же задача и то же начало) второй записи не создаёт.
	 *
	 * @param int   $user_id Пользователь.
	 * @param int   $node_id Задача или подзадача.
	 * @param mixed $minutes Фактические минуты, 1–45.
	 * @param mixed $started Начало сессии: секунды эпохи по часам устройства.
	 * @return array<string,mixed>|\WP_Error Сводка задачи с ключами `session` и `created`.
	 */
	public static function record( int $user_id, int $node_id, mixed $minutes, mixed $started ) {
		$node = Nodes::row( $node_id );
		if ( ! $node || ! office_can_read_node( $user_id, $node ) ) {
			return Rest\Base::not_found( 'Задача не найдена: фокус-сессия не записана.' );
		}
		if ( $node['depth'] < 2 ) {
			return Db::bad( 'office_bad_focus', 'Фокус-сессия пишется к задаче или подзадаче.' );
		}
		if ( ! is_int( $minutes ) || $minutes < 1 || $minutes > self::MINUTES_MAX ) {
			return Db::bad( 'office_bad_focus', sprintf( 'Минуты фокус-сессии: целое от 1 до %d.', self::MINUTES_MAX ) );
		}
		$now = time();
		if ( ! is_int( $started ) || $started < $now - self::PAST_MAX || $started > $now + self::AHEAD_MAX ) {
			return Db::bad( 'office_bad_focus', 'Начало фокус-сессии: не раньше месяца назад и не в будущем.' );
		}

		global $wpdb;
		$table      = Schema::table( 'focus_sessions' );
		$started_at = gmdate( 'Y-m-d H:i:s', $started );
		// День — по часовому поясу сайта; спешащие часы устройства не уводят запись в завтра.
		$day     = wp_date( 'Y-m-d', min( $started, $now ) );
		$created = $wpdb->query(
			$wpdb->prepare(
				"INSERT IGNORE INTO $table (user_id, node_id, day, minutes, started_at, created_at) VALUES (%d, %d, %s, %d, %s, %s)",
				$user_id,
				$node_id,
				$day,
				$minutes,
				$started_at,
				Schema::now()
			)
		);
		if ( false === $created ) {
			return Rest\Base::db_error();
		}
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT id, day, minutes FROM $table WHERE user_id = %d AND node_id = %d AND started_at = %s", $user_id, $node_id, $started_at ), ARRAY_A );
		if ( ! $row ) {
			return Rest\Base::db_error();
		}
		return self::for_node( $user_id, $node_id ) + array(
			'session' => self::shape( $row ),
			'created' => $created > 0,
		);
	}

	/**
	 * Удаляет ошибочную запись.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Запись.
	 * @return array<string,mixed>|\WP_Error Сводка задачи.
	 */
	public static function delete( int $user_id, int $id ) {
		global $wpdb;
		$table   = Schema::table( 'focus_sessions' );
		$node_id = (int) $wpdb->get_var( $wpdb->prepare( "SELECT node_id FROM $table WHERE id = %d AND user_id = %d", $id, $user_id ) );
		if ( ! $node_id ) {
			return Rest\Base::not_found( 'Запись не найдена. Обнови страницу.' );
		}
		if ( false === $wpdb->delete( $table, array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return self::for_node( $user_id, $node_id ) + array( 'deleted' => true );
	}

	/**
	 * Записи удаляемых задач. Внутри транзакции.
	 *
	 * @param int[] $node_ids Узлы.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_nodes( array $node_ids ): void {
		if ( ! $node_ids ) {
			return;
		}
		global $wpdb;
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'focus_sessions' ) . ' WHERE node_id IN (' . Db::ids( $node_ids ) . ')' ) );
	}
}
