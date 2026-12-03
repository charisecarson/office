<?php
/**
 * Файлы задач (ТЗ, 3.5 и 4.2): закрытый каталог, случайные имена, выдача через PHP.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Файл лежит в uploads/office-private/ под именем-токеном без расширения и отдаётся только после проверки прав.
 */
final class Files {

	public const DIR        = 'office-private';
	public const NAME_MAX   = 255;
	public const PROBE_FILE = 'probe.txt';
	public const PROBE_BODY = 'office-private-probe';
	public const BULK_MAX   = 100;

	private const IMAGE_TYPES  = array( 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif' );
	private const INLINE_TYPES = array( 'application/pdf' );

	/**
	 * Файл по id.
	 *
	 * @param int $id Файл.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'files' );
		$row   = $wpdb->get_row(
			$wpdb->prepare( "SELECT id, project_id, node_id, note_id, material_id, token, original_name, mime_type, size_bytes, is_image, created_at FROM $table WHERE id = %d", $id ),
			ARRAY_A
		);
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Файлы задачи, новые сверху.
	 *
	 * @param int $node_id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'files' );
		$notes = Schema::table( 'notes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT f.id, f.project_id, f.node_id, f.note_id, f.material_id, f.token, f.original_name, f.mime_type, f.size_bytes, f.is_image, f.created_at, n.title AS note_title
				FROM $table f LEFT JOIN $notes n ON n.id = f.note_id
				WHERE f.node_id = %d ORDER BY f.created_at DESC, f.id DESC",
				$node_id
			),
			ARRAY_A
		);
		return array_map( static fn( $r ) => self::shape( self::cast( $r ), $r['note_title'] ?? null ), $rows ? $rows : array() );
	}

	/**
	 * Все файлы проекта для вкладки «Файлы» (шаг К1): файлы самого проекта, его задач и подзадач, пунктов сбора материалов.
	 * Новые сверху. Файлы архивных задач и архивного проекта не показываются; файлы справочника (без проекта) в проект не попадают.
	 * В каждом файле source — откуда он: проект, задача (со ссылкой) или пункт сбора материалов.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>>
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table     = Schema::table( 'files' );
		$notes     = Schema::table( 'notes' );
		$nodes     = Schema::table( 'nodes' );
		$materials = Schema::table( 'materials' );
		$rows      = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT f.id, f.project_id, f.node_id, f.note_id, f.material_id, f.token, f.original_name, f.mime_type, f.size_bytes, f.is_image, f.created_at,
					n.title AS note_title, s.title AS node_title, s.depth AS node_depth, m.title AS material_title
				FROM $table f
				LEFT JOIN $notes n ON n.id = f.note_id
				LEFT JOIN $nodes s ON s.id = f.node_id
				LEFT JOIN $materials m ON m.id = f.material_id
				WHERE f.project_id = %d ORDER BY f.created_at DESC, f.id DESC",
				$project_id
			),
			ARRAY_A
		);
		if ( ! $rows ) {
			return array();
		}
		$hidden = Search::hidden_ids();
		$out    = array();
		foreach ( $rows as $row ) {
			if ( isset( $hidden[ (int) $row['node_id'] ] ) ) {
				continue;
			}
			$file   = self::shape( self::cast( $row ), $row['note_title'] ?? null );
			$depth  = null === $row['node_depth'] ? -1 : (int) $row['node_depth'];
			$source = array(
				'kind'  => 'project',
				'title' => '',
				'url'   => home_url( '/project/' . $project_id . '/' ),
			);
			if ( $depth >= 2 ) {
				$source = array(
					'kind'  => 'task',
					'title' => (string) $row['node_title'],
					'url'   => home_url( '/task/' . (int) $row['node_id'] . '/' ),
				);
			} elseif ( ! empty( $row['material_id'] ) ) {
				$source['kind']  = 'material';
				$source['title'] = (string) ( $row['material_title'] ?? '' );
			}
			$file['source'] = $source;
			$out[]          = $file;
		}
		return $out;
	}

	/**
	 * Файлы пунктов сбора материалов: id пункта => файлы по порядку загрузки.
	 *
	 * @param int[] $material_ids Пункты.
	 * @return array<int,list<array<string,mixed>>>
	 */
	public static function for_materials( array $material_ids ): array {
		if ( ! $material_ids ) {
			return array();
		}
		global $wpdb;
		$table = Schema::table( 'files' );
		$rows  = $wpdb->get_results(
			"SELECT id, project_id, node_id, note_id, material_id, token, original_name, mime_type, size_bytes, is_image, created_at FROM $table WHERE material_id IN (" . Db::ids( $material_ids ) . ') ORDER BY created_at, id',
			ARRAY_A
		);
		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$file                                  = self::cast( $row );
			$out[ (int) $file['material_id'] ][] = self::shape( $file, null );
		}
		return $out;
	}

	/**
	 * Загрузка файла в задачу или проект.
	 *
	 * @param int                 $node_id Узел.
	 * @param array<string,mixed> $upload  Элемент $_FILES.
	 * @param int                 $user_id Автор.
	 * @param int                 $material_id Пункт сбора материалов, если файл прикладывается к нему (шаг 9.5); иначе 0.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function upload( int $node_id, array $upload, int $user_id, int $material_id = 0 ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( 1 === $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Файлы есть у проекта и задач, у направления их нет.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$error = (int) ( $upload['error'] ?? UPLOAD_ERR_NO_FILE );
		if ( UPLOAD_ERR_OK !== $error ) {
			return Db::bad( 'office_upload', self::upload_message( $error ) );
		}
		$tmp = (string) ( $upload['tmp_name'] ?? '' );
		if ( '' === $tmp || ! is_uploaded_file( $tmp ) ) {
			return Db::bad( 'office_upload', 'Файл не получен.' );
		}
		$size = (int) filesize( $tmp );
		$max  = Settings::max_file_mb() * 1048576;
		if ( $size <= 0 ) {
			return Db::bad( 'office_upload', 'Файл пустой.' );
		}
		if ( $size > $max ) {
			return Db::bad( 'office_too_big', sprintf( 'Файл больше лимита: %d МБ.', Settings::max_file_mb() ) );
		}

		[ $mime, $is_image ] = self::detect( $tmp );
		$dir                 = self::ensure_dir();
		if ( ! $dir ) {
			return new \WP_Error( 'office_storage', 'Не удалось создать каталог для файлов.', array( 'status' => 500 ) );
		}
		$token = bin2hex( random_bytes( 16 ) );
		if ( ! move_uploaded_file( $tmp, $dir . '/' . $token ) ) {
			return new \WP_Error( 'office_storage', 'Не удалось сохранить файл на сервере.', array( 'status' => 500 ) );
		}
		chmod( $dir . '/' . $token, 0640 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.chmod_chmod, WordPress.WP.AlternativeFunctions.file_system_operations_chmod

		global $wpdb;
		$table = Schema::table( 'files' );
		$ok    = $wpdb->insert(
			$table,
			array_filter( array( 'material_id' => $material_id ) ) + array(
				'project_id'    => $node['project_id'],
				'node_id'       => $node['id'],
				'token'         => $token,
				'original_name' => self::clean_name( (string) ( $upload['name'] ?? '' ) ),
				'mime_type'     => $mime,
				'size_bytes'    => $size,
				'is_image'      => $is_image ? 1 : 0,
				'created_by'    => $user_id,
				'created_at'    => Schema::now(),
			)
		);
		if ( ! $ok ) {
			wp_delete_file( $dir . '/' . $token );
			return Rest\Base::db_error();
		}
		Nodes::touch( $node['project_id'] );
		$row = self::row( (int) $wpdb->insert_id );
		return $row ? self::shape( $row, null ) : Rest\Base::db_error();
	}

	/**
	 * Удаление файла: запись и сам файл с диска.
	 *
	 * @param int $id Файл.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		$file = self::row( $id );
		if ( ! $file ) {
			return Rest\Base::not_found( 'Файл не найден. Обнови страницу.' );
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'files' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		self::unlink_tokens( array( $file['token'] ) );
		if ( $file['project_id'] ) {
			Nodes::touch( $file['project_id'] );
		}
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * «Удалить все файлы в проекте» (вкладка «Файлы» проекта): удаляет записи и файлы с диска у всего, что вкладка показывает
	 * (Files::for_project). Файлы архивных задач, которых во вкладке нет, остаются. Посты и пункты сбора материалов не меняются.
	 *
	 * @param int $project_id Проект.
	 * @return array{deleted:int}|\WP_Error
	 */
	public static function delete_for_project( int $project_id ) {
		$ids = array_map( static fn( $f ) => (int) $f['id'], self::for_project( $project_id ) );
		if ( ! $ids ) {
			return array( 'deleted' => 0 );
		}
		global $wpdb;
		$table  = Schema::table( 'files' );
		$list   = Db::ids( $ids );
		$tokens = $wpdb->get_col( $wpdb->prepare( "SELECT token FROM $table WHERE project_id = %d AND id IN ($list)", $project_id ) );
		$done   = $wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE project_id = %d AND id IN ($list)", $project_id ) );
		if ( false === $done ) {
			return Rest\Base::db_error();
		}
		self::unlink_tokens( $tokens ? $tokens : array() );
		Nodes::touch( $project_id );
		return array( 'deleted' => (int) $done );
	}

	/**
	 * «Удалить все файлы в задаче»: записи и файлы с диска у всего, что показывает вкладка «Файлы» задачи (Files::for_node).
	 *
	 * @param int $node_id Задача или подзадача.
	 * @return array{deleted:int}|\WP_Error
	 */
	public static function delete_for_node( int $node_id ) {
		return self::remove( array_map( static fn( $f ) => (int) $f['id'], self::for_node( $node_id ) ) );
	}

	/**
	 * Массовое удаление выбранных файлов (кнопка «Удалить файлы» во вкладках «Файлы» задачи и проекта): один запрос и одна команда
	 * DELETE. Все id проверяются заранее по списку того, что вкладка показывает ($allowed): любой лишний, чужой или несуществующий id
	 * отклоняет весь запрос, ничего не удаляется (404, в data.rejected — какие id не подошли).
	 *
	 * @param int[] $ids     Выбранные файлы.
	 * @param int[] $allowed Файлы, которые можно удалить в этой вкладке.
	 * @return array{deleted:int}|\WP_Error
	 */
	public static function delete_many( array $ids, array $allowed ) {
		$ids = array_values( array_unique( array_filter( array_map( 'intval', $ids ), static fn( $id ) => $id > 0 ) ) );
		if ( ! $ids ) {
			return array( 'deleted' => 0 );
		}
		if ( count( $ids ) > self::BULK_MAX ) {
			return Db::bad( 'office_too_many', sprintf( 'За один раз можно удалить не больше %d файлов.', self::BULK_MAX ) );
		}
		$rejected = array_values( array_diff( $ids, array_map( 'intval', $allowed ) ) );
		if ( $rejected ) {
			return new \WP_Error(
				'office_not_found',
				'Некоторых файлов нет в этом списке. Обнови страницу.',
				array(
					'status'   => 404,
					'rejected' => $rejected,
				)
			);
		}
		return self::remove( $ids );
	}

	/**
	 * Удаляет записи одной командой и файлы с диска; id уже проверены вызывающим.
	 *
	 * @param int[] $ids Файлы.
	 * @return array{deleted:int}|\WP_Error
	 */
	private static function remove( array $ids ) {
		if ( ! $ids ) {
			return array( 'deleted' => 0 );
		}
		global $wpdb;
		$table   = Schema::table( 'files' );
		$list    = Db::ids( $ids );
		$tokens  = $wpdb->get_col( "SELECT token FROM $table WHERE id IN ($list)" );
		$project = (int) $wpdb->get_var( "SELECT project_id FROM $table WHERE id IN ($list) LIMIT 1" );
		$done    = $wpdb->query( "DELETE FROM $table WHERE id IN ($list)" );
		if ( false === $done ) {
			return Rest\Base::db_error();
		}
		self::unlink_tokens( $tokens ? $tokens : array() );
		if ( $project ) {
			Nodes::touch( $project );
		}
		return array( 'deleted' => (int) $done );
	}

	/**
	 * Удаляет файлы с диска по токенам (после того, как записи удалены).
	 *
	 * @param string[] $tokens Токены.
	 */
	public static function unlink_tokens( array $tokens ): void {
		$dir = self::dir();
		foreach ( $tokens as $token ) {
			if ( preg_match( '/^[0-9a-f]{32}$/', (string) $token ) && is_file( $dir . '/' . $token ) ) {
				wp_delete_file( $dir . '/' . $token );
			}
		}
	}

	/**
	 * Файл для ответа API.
	 *
	 * @param array<string,mixed> $row        Строка после cast().
	 * @param string|null         $note_title Заголовок заметки, если файл вставлен в неё.
	 * @return array<string,mixed>
	 */
	public static function shape( array $row, ?string $note_title ): array {
		return array(
			'id'         => $row['id'],
			'node_id'    => $row['node_id'],
			'note_id'    => $row['note_id'],
			'material_id' => $row['material_id'] ?? null,
			'note_title' => $note_title,
			'name'       => $row['original_name'],
			'mime'       => $row['mime_type'],
			'size'       => $row['size_bytes'],
			'is_image'   => $row['is_image'],
			'url'        => self::path( $row ),
			'created_at' => Db::iso( $row['created_raw'] ),
		);
	}

	/**
	 * Адрес файла от корня сайта: /file/{id}-{токен}/{имя}.
	 *
	 * @param array<string,mixed> $row Файл.
	 */
	public static function path( array $row ): string {
		return '/file/' . $row['id'] . '-' . $row['token'] . '/' . rawurlencode( $row['original_name'] );
	}

	/**
	 * Может ли пользователь получить файл. Файл без проекта (справочник) и файл без заметки (список файлов задачи) —
	 * только office_manage; клиент получает файл, вставленный в заметку, которую он видит.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param array<string,mixed> $file    Строка файла.
	 */
	private static function can_read( int $user_id, array $file ): bool {
		if ( ! $file['project_id'] || ! office_can_read_project( $user_id, (int) $file['project_id'] ) ) {
			return false;
		}
		if ( office_can_manage( $user_id ) ) {
			return true;
		}
		$note = $file['note_id'] ? Notes::row( (int) $file['note_id'] ) : null;
		return $note && office_can_read_note( $user_id, $note );
	}

	/**
	 * Выдача по адресу /file/{id}-{токен}/…: гость уже ушёл на вход в Hardening::gate.
	 * Нет прав и неверный токен — одинаково 404.
	 */
	public static function maybe_serve(): void {
		$path = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( sanitize_url( wp_unslash( $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH ) : '';
		if ( ! preg_match( '~^/file/(\d+)-([0-9a-f]{32})(?:/|$)~', $path, $m ) ) {
			return;
		}
		$file = self::row( (int) $m[1] );
		if ( ! $file || ! hash_equals( $file['token'], $m[2] ) || ! self::can_read( get_current_user_id(), $file ) ) {
			self::not_found();
		}
		$disk = self::dir() . '/' . $file['token'];
		if ( ! is_file( $disk ) ) {
			self::not_found();
		}

		$inline = $file['is_image'] || in_array( $file['mime_type'], self::INLINE_TYPES, true );
		$type   = $inline ? $file['mime_type'] : 'application/octet-stream';
		$etag   = '"' . $file['id'] . '-' . $file['token'] . '"';

		nocache_headers();
		header_remove( 'Cache-Control' );
		header( 'Cache-Control: private, max-age=86400' );
		header( 'ETag: ' . $etag );
		header( 'X-Content-Type-Options: nosniff' );
		if ( isset( $_SERVER['HTTP_IF_NONE_MATCH'] ) && trim( sanitize_text_field( wp_unslash( $_SERVER['HTTP_IF_NONE_MATCH'] ) ) ) === $etag ) {
			status_header( 304 );
			exit;
		}

		$name = str_replace( array( '"', '\\', "\r", "\n" ), '_', $file['original_name'] );
		header( 'Content-Type: ' . $type );
		header( 'Content-Length: ' . (int) filesize( $disk ) );
		header( 'Content-Disposition: ' . ( $inline ? 'inline' : 'attachment' ) . '; filename="' . $name . '"; filename*=UTF-8\'\'' . rawurlencode( $file['original_name'] ) );
		if ( $file['is_image'] ) {
			header( "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox" );
		}
		status_header( 200 );
		if ( isset( $_SERVER['REQUEST_METHOD'] ) && 'HEAD' === $_SERVER['REQUEST_METHOD'] ) {
			exit;
		}
		while ( ob_get_level() > 0 ) {
			ob_end_clean();
		}
		readfile( $disk ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile
		exit;
	}

	/**
	 * Проверка закрытости каталога: запрашивает пробный файл по прямому адресу.
	 *
	 * @return array{state:string,status:int,url:string}
	 */
	public static function check_protection(): array {
		$dir = self::ensure_dir();
		$up  = wp_upload_dir();
		$url = trailingslashit( $up['baseurl'] ) . self::DIR . '/' . self::PROBE_FILE;
		if ( ! $dir ) {
			return array(
				'state'  => 'unknown',
				'status' => 0,
				'url'    => $url,
			);
		}
		$res = wp_remote_get( $url, array( 'timeout' => 8, 'redirection' => 0, 'sslverify' => true ) ); // phpcs:ignore WordPress.Arrays.ArrayDeclarationSpacing
		if ( is_wp_error( $res ) ) {
			return array(
				'state'  => 'unknown',
				'status' => 0,
				'url'    => $url,
			);
		}
		$status = (int) wp_remote_retrieve_response_code( $res );
		$open   = 200 === $status && str_contains( (string) wp_remote_retrieve_body( $res ), self::PROBE_BODY );
		return array(
			'state'  => $open ? 'open' : 'closed',
			'status' => $status,
			'url'    => $url,
		);
	}

	/**
	 * Каталог файлов.
	 */
	public static function dir(): string {
		$up = wp_upload_dir( null, false );
		return $up['basedir'] . '/' . self::DIR;
	}

	/**
	 * Создаёт каталог с .htaccess, index.php и пробным файлом. Возвращает путь или null.
	 */
	public static function ensure_dir(): ?string {
		$dir = self::dir();
		if ( ! wp_mkdir_p( $dir ) ) {
			return null;
		}
		$guard = array(
			'.htaccess'      => "# Прямой доступ закрыт: файлы отдаёт только PHP после проверки прав.\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\nOptions -Indexes\n",
			'index.php'      => "<?php\n// Silence is golden.\n",
			self::PROBE_FILE => self::PROBE_BODY . "\n",
		);
		foreach ( $guard as $name => $body ) {
			if ( ! is_file( $dir . '/' . $name ) ) {
				file_put_contents( $dir . '/' . $name, $body ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			}
		}
		return $dir;
	}

	/**
	 * Тип по содержимому. Картинка — только если файл действительно открывается как изображение допустимого типа.
	 *
	 * @param string $path Путь к временному файлу.
	 * @return array{0:string,1:bool}
	 */
	private static function detect( string $path ): array {
		$mime = 'application/octet-stream';
		if ( function_exists( 'finfo_open' ) ) {
			$finfo = finfo_open( FILEINFO_MIME_TYPE );
			if ( $finfo ) {
				$found = finfo_file( $finfo, $path );
				finfo_close( $finfo );
				if ( is_string( $found ) && preg_match( '~^[a-z0-9.+-]+/[a-z0-9.+-]+$~i', $found ) ) {
					$mime = strtolower( $found );
				}
			}
		}
		$is_image = false;
		if ( in_array( $mime, self::IMAGE_TYPES, true ) ) {
			$size     = @getimagesize( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			$is_image = is_array( $size ) && $size[0] > 0 && $size[1] > 0;
			if ( ! $is_image ) {
				$mime = 'application/octet-stream';
			}
		}
		return array( substr( $mime, 0, 100 ), $is_image );
	}

	/**
	 * Имя файла как набрано: без пути и управляющих символов.
	 *
	 * @param string $name Имя от клиента.
	 */
	private static function clean_name( string $name ): string {
		$name = Text::line( str_replace( array( '/', '\\' ), ' ', $name ) );
		$name = '' === $name ? 'файл' : $name;
		return mb_substr( $name, 0, self::NAME_MAX, 'UTF-8' );
	}

	/**
	 * Сообщение о коде ошибки загрузки PHP.
	 *
	 * @param int $code UPLOAD_ERR_*.
	 */
	private static function upload_message( int $code ): string {
		return match ( $code ) {
			UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => sprintf( 'Файл больше лимита хостинга: %d МБ.', Settings::host_limit_mb() ),
			UPLOAD_ERR_PARTIAL                        => 'Файл загрузился не полностью. Попробуй ещё раз.',
			UPLOAD_ERR_NO_FILE                        => 'Файл не выбран.',
			default                                   => 'Не удалось загрузить файл.',
		};
	}

	/**
	 * 404 без подробностей.
	 */
	private static function not_found(): never {
		status_header( 404 );
		nocache_headers();
		exit;
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		return array(
			'id'            => (int) $row['id'],
			'project_id'    => null === $row['project_id'] ? null : (int) $row['project_id'],
			'node_id'       => null === $row['node_id'] ? null : (int) $row['node_id'],
			'note_id'       => null === $row['note_id'] ? null : (int) $row['note_id'],
			'material_id'   => null === ( $row['material_id'] ?? null ) ? null : (int) $row['material_id'],
			'token'         => (string) $row['token'],
			'original_name' => (string) $row['original_name'],
			'mime_type'     => (string) $row['mime_type'],
			'size_bytes'    => (int) $row['size_bytes'],
			'is_image'      => (bool) (int) $row['is_image'],
			'created_raw'   => (string) $row['created_at'],
		);
	}
}
